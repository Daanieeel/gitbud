//! The CI state of a commit: every check run (paginated) plus the legacy commit statuses, merged
//! into one list of the same shape.
//!
//! Pagination stays correct with 304 answers (see `etag.rs`): both responses carry a
//! `total_count`, so a new entry on a later page changes the first page's body and `ETag` too.

use reqwest::header::{HeaderMap, LINK};
use reqwest::StatusCode;
use serde::de::DeserializeOwned;
use serde::Deserialize;

use super::api::CheckRun;
use super::client::{check, send_with_retry, GhClient};

/// A runaway guard: 1000 check runs or statuses on one commit.
const MAX_PAGES: usize = 10;

#[derive(Deserialize)]
struct CheckRunsPage {
    check_runs: Vec<CheckRun>,
}

#[derive(Deserialize)]
struct StatusPage {
    #[serde(default)]
    statuses: Vec<CommitStatus>,
}

#[derive(Deserialize)]
struct CommitStatus {
    context: String,
    state: String,
    target_url: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

impl From<CommitStatus> for CheckRun {
    fn from(status: CommitStatus) -> Self {
        let pending = status.state == "pending";
        // GitHub's `error` state has no check-run conclusion of its own; it counts as failed.
        let conclusion = match status.state.as_str() {
            "success" => "success",
            _ => "failure",
        };
        CheckRun {
            name: status.context,
            status: if pending { "in_progress" } else { "completed" }.to_string(),
            conclusion: (!pending).then(|| conclusion.to_string()),
            html_url: status.target_url.unwrap_or_default(),
            started_at: status.created_at,
            completed_at: status.updated_at.filter(|_| !pending),
        }
    }
}

/// The `rel="next"` target of a `Link` header.
fn next_link(headers: &HeaderMap) -> Option<reqwest::Url> {
    let value = headers.get(LINK)?.to_str().ok()?;
    value.split(',').find_map(|part| {
        let (url, params) = part.split_once(';')?;
        if !params.split(';').any(|p| p.trim() == r#"rel="next""#) {
            return None;
        }
        reqwest::Url::parse(url.trim().trim_start_matches('<').trim_end_matches('>')).ok()
    })
}

/// Every page starting at `path`. `None` when the endpoint itself is not available to the token
/// and `optional` is set.
async fn pages<T: DeserializeOwned>(
    gh: &GhClient,
    path: &str,
    optional: bool,
) -> Result<Vec<T>, String> {
    let mut request = gh.get(path);
    let mut out = Vec::new();
    for _ in 0..MAX_PAGES {
        let res = send_with_retry(request).await?;
        let unavailable = matches!(res.status(), StatusCode::FORBIDDEN | StatusCode::NOT_FOUND)
            && res
                .headers()
                .get("x-ratelimit-remaining")
                .map(|v| v.as_bytes())
                != Some(b"0");
        if optional && unavailable {
            return Ok(out);
        }
        let res = check(res).await?;
        // The token only ever goes to the configured API, whatever the header says.
        let next = next_link(res.headers()).filter(|url| url.as_str().starts_with(gh.base()));
        out.push(res.json::<T>().await.map_err(|e| e.to_string())?);
        let Some(next) = next else {
            break;
        };
        request = gh.get_url(next);
    }
    Ok(out)
}

pub(super) async fn commit_checks(
    gh: &GhClient,
    owner: &str,
    repo: &str,
    sha: &str,
) -> Result<Vec<CheckRun>, String> {
    let commit = format!("/repos/{owner}/{repo}/commits/{sha}");
    let runs_path = format!("{commit}/check-runs?per_page=100");
    let statuses_path = format!("{commit}/status?per_page=100");
    let mut runs: Vec<CheckRun> = pages::<CheckRunsPage>(gh, &runs_path, false)
        .await?
        .into_iter()
        .flat_map(|page| page.check_runs)
        .collect();
    // A token without the "commit statuses" permission must not hide the check runs.
    let statuses = pages::<StatusPage>(gh, &statuses_path, true).await?;
    runs.extend(
        statuses
            .into_iter()
            .flat_map(|page| page.statuses)
            .map(CheckRun::from),
    );
    Ok(runs)
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    fn run(name: &str) -> String {
        format!(
            r#"{{"name":"{name}","status":"completed","conclusion":"success","html_url":"https://x/{name}","started_at":null,"completed_at":null}}"#
        )
    }

    #[test]
    fn reads_every_page_and_adds_legacy_statuses() {
        tauri::async_runtime::block_on(async {
            // The `Link` header needs the server's own address, only known once it runs.
            let base = std::sync::Arc::new(std::sync::OnceLock::<String>::new());
            let seen = base.clone();
            let mock = Mock::start(move |request, _| {
                let path = request.path.as_str();
                if path.contains("/status") {
                    return Reply::json(
                        200,
                        r#"{"statuses":[{"context":"legacy","state":"error","target_url":null}]}"#,
                    );
                }
                if path.ends_with("page=2") {
                    return Reply::json(200, &format!(r#"{{"check_runs":[{}]}}"#, run("b")));
                }
                let next = format!(
                    r#"<{}/repos/o/r/commits/s/check-runs?per_page=100&page=2>; rel="next""#,
                    seen.get().map(String::as_str).unwrap_or_default()
                );
                Reply::json(200, &format!(r#"{{"check_runs":[{}]}}"#, run("a")))
                    .header("link", next)
            })
            .await;
            let _ = base.set(mock.url.clone());
            let gh = GhClient::with_base(&mock.url, "checks-token");
            let runs = commit_checks(&gh, "o", "r", "s").await.expect("checks");
            let names: Vec<&str> = runs.iter().map(|r| r.name.as_str()).collect();
            assert_eq!(names, ["a", "b", "legacy"]);
            assert_eq!(runs[2].status, "completed");
            assert_eq!(runs[2].conclusion.as_deref(), Some("failure"));
        });
    }

    #[test]
    fn a_commit_with_only_pending_statuses_is_pending() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|request, _| {
                if request.path.contains("/status") {
                    Reply::json(200, r#"{"statuses":[{"context":"ci","state":"pending"}]}"#)
                } else {
                    Reply::json(200, r#"{"check_runs":[]}"#)
                }
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "pending-token");
            let runs = commit_checks(&gh, "o", "r", "s").await.expect("checks");
            assert_eq!(runs.len(), 1);
            assert_eq!(runs[0].status, "in_progress");
            assert_eq!(runs[0].conclusion, None);
        });
    }

    #[test]
    fn a_forbidden_status_endpoint_keeps_the_check_runs() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|request, _| {
                if request.path.contains("/status") {
                    Reply::json(403, r#"{"message":"Resource not accessible"}"#)
                } else {
                    Reply::json(200, &format!(r#"{{"check_runs":[{}]}}"#, run("a")))
                }
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "forbidden-token");
            let runs = commit_checks(&gh, "o", "r", "s").await.expect("checks");
            assert_eq!(runs.len(), 1);
        });
    }
}
