//! CI check details: job steps, job logs and re-runs through the GitHub Actions API, and the
//! check run output for checks reported by other apps. The serialized types are provider
//! neutral so other forges can return the same shapes from the same commands.

use std::collections::VecDeque;
use std::time::Duration;

use reqwest::header::{ACCEPT, LOCATION, USER_AGENT};
use reqwest::{StatusCode, Url};
use serde::{Deserialize, Serialize};

use super::api::{send_checked, GhClient};

/// Largest log tail handed to the frontend. Logs can be tens of MB and the end is where the
/// failure is, so the beginning is what gets dropped.
const MAX_LOG_BYTES: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, Serialize)]
pub struct CheckDetail {
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub url: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    /// Set when the check is a CI job with steps and a log.
    pub job: Option<CiJob>,
    /// Set for checks that only report a result (other apps).
    pub report: Option<CheckReport>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CiJob {
    pub id: String,
    /// The workflow run (pipeline) the job belongs to, used for re-runs.
    pub run_id: String,
    pub steps: Vec<CiStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CiStep {
    pub number: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CheckReport {
    pub provider_name: Option<String>,
    pub title: Option<String>,
    pub summary: Option<String>,
    pub text: Option<String>,
    pub external_url: Option<String>,
    pub annotations: Vec<CheckAnnotation>,
    pub annotations_total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckAnnotation {
    pub path: String,
    pub start_line: u64,
    pub end_line: u64,
    #[serde(rename(deserialize = "annotation_level"))]
    pub level: Option<String>,
    pub title: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JobLog {
    pub text: String,
    /// Bytes dropped from the start of the log because of the size cap, 0 when complete.
    pub omitted_bytes: u64,
}

#[derive(Deserialize)]
struct RawJob {
    id: u64,
    run_id: u64,
    name: String,
    status: String,
    conclusion: Option<String>,
    html_url: String,
    started_at: Option<String>,
    completed_at: Option<String>,
    #[serde(default)]
    steps: Vec<CiStep>,
}

impl From<RawJob> for CheckDetail {
    fn from(raw: RawJob) -> Self {
        CheckDetail {
            name: raw.name,
            status: raw.status,
            conclusion: raw.conclusion,
            url: raw.html_url,
            started_at: raw.started_at,
            completed_at: raw.completed_at,
            job: Some(CiJob {
                id: raw.id.to_string(),
                run_id: raw.run_id.to_string(),
                steps: raw.steps,
            }),
            report: None,
        }
    }
}

#[derive(Deserialize)]
struct RawApp {
    slug: Option<String>,
    name: Option<String>,
}

#[derive(Deserialize, Default)]
struct RawOutput {
    title: Option<String>,
    summary: Option<String>,
    text: Option<String>,
    #[serde(default)]
    annotations_count: u64,
}

#[derive(Deserialize)]
struct RawCheckRun {
    id: u64,
    name: String,
    status: String,
    conclusion: Option<String>,
    html_url: String,
    details_url: Option<String>,
    started_at: Option<String>,
    completed_at: Option<String>,
    app: Option<RawApp>,
    #[serde(default)]
    output: RawOutput,
}

impl RawCheckRun {
    fn is_actions_job(&self) -> bool {
        self.app.as_ref().and_then(|app| app.slug.as_deref()) == Some("github-actions")
    }

    fn into_detail(self, annotations: Vec<CheckAnnotation>) -> CheckDetail {
        CheckDetail {
            name: self.name,
            status: self.status,
            conclusion: self.conclusion,
            url: self.html_url,
            started_at: self.started_at,
            completed_at: self.completed_at,
            job: None,
            report: Some(CheckReport {
                provider_name: self.app.and_then(|app| app.name),
                title: self.output.title,
                summary: self.output.summary,
                text: self.output.text,
                external_url: self.details_url,
                annotations,
                annotations_total: self.output.annotations_count,
            }),
        }
    }
}

/// What a check's web URL points at.
#[derive(Debug, PartialEq)]
enum CheckRef {
    Job(u64),
    CheckRun(u64),
}

/// Actions checks link to `.../actions/runs/{run}/job/{job}`, checks from other apps to
/// `.../runs/{check_run}`.
fn parse_check_url(url: &str) -> Option<CheckRef> {
    let path = url.split(['?', '#']).next()?;
    let segments: Vec<&str> = path.trim_end_matches('/').split('/').collect();
    match segments.as_slice() {
        [.., "actions", "runs", _, "job" | "jobs", id] => id.parse().ok().map(CheckRef::Job),
        [.., "runs", id] => id.parse().ok().map(CheckRef::CheckRun),
        _ => None,
    }
}

async fn fetch_job(gh: &GhClient, owner: &str, repo: &str, id: u64) -> Result<CheckDetail, String> {
    let res = send_checked(gh.get(&format!("/repos/{owner}/{repo}/actions/jobs/{id}"))).await?;
    let raw: RawJob = res.json().await.map_err(|e| e.to_string())?;
    Ok(raw.into())
}

pub async fn get_check_detail(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    check_url: &str,
) -> Result<CheckDetail, String> {
    let check = parse_check_url(check_url)
        .ok_or("This check can't be shown in GitBud. Open it in the browser instead.")?;
    let gh = GhClient::new(host, token)?;
    let id = match check {
        CheckRef::Job(id) => return fetch_job(&gh, owner, repo, id).await,
        CheckRef::CheckRun(id) => id,
    };
    let path = format!("/repos/{owner}/{repo}/check-runs/{id}");
    let res = send_checked(gh.get(&path)).await?;
    let raw: RawCheckRun = res.json().await.map_err(|e| e.to_string())?;
    if raw.is_actions_job() {
        return fetch_job(&gh, owner, repo, raw.id).await;
    }
    let annotations = if raw.output.annotations_count == 0 {
        Vec::new()
    } else {
        let res = send_checked(gh.get(&format!("{path}/annotations?per_page=100"))).await?;
        res.json().await.map_err(|e| e.to_string())?
    };
    Ok(raw.into_detail(annotations))
}

fn transport_err(err: reqwest::Error) -> String {
    // The URL of a redirect target is a signed credential, never put it into a message.
    let err = err.without_url();
    if err.is_timeout() {
        "GitHub request timed out, check your internet connection.".to_string()
    } else if err.is_connect() {
        "Couldn't connect to GitHub, check your internet connection.".to_string()
    } else {
        err.to_string()
    }
}

/// GET for endpoints that redirect to a signed download URL on another host (job logs, release
/// assets). Redirects are followed by hand so the token is only ever sent to the API's own
/// origin.
pub(super) async fn get_following_redirects(
    url: Url,
    token: &str,
    accept: &str,
) -> Result<reqwest::Response, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(6))
        // Per read rather than for the whole request, large downloads take a while.
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let origin = url.origin();
    let mut next = url;
    for _ in 0..=MAX_REDIRECTS {
        let mut request = client
            .get(next.clone())
            .header(USER_AGENT, "GitBud")
            .header(ACCEPT, accept);
        if next.origin() == origin {
            request = request.bearer_auth(token);
        }
        let res = request.send().await.map_err(transport_err)?;
        let status = res.status();
        if status.is_success() {
            return Ok(res);
        }
        if !status.is_redirection() {
            let body = res.text().await.unwrap_or_default();
            return Err(format!("GitHub API error {status}: {body}"));
        }
        let location = res
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or("GitHub sent a redirect without a target")?;
        next = next.join(location).map_err(|e| e.to_string())?;
    }
    Err("GitHub redirected too many times".to_string())
}

/// The API URL `gh` would request for `path`.
pub(super) fn api_url(gh: &GhClient, path: &str) -> Result<Url, String> {
    let request = gh.get(path).build().map_err(|e| e.to_string())?;
    Ok(request.url().clone())
}

/// Reads the body keeping only the last `cap` bytes, cut at a line start.
async fn read_tail(mut res: reqwest::Response, cap: usize) -> Result<JobLog, String> {
    let mut tail: VecDeque<u8> = VecDeque::new();
    let mut omitted: u64 = 0;
    while let Some(chunk) = res.chunk().await.map_err(transport_err)? {
        tail.extend(chunk.iter());
        if tail.len() > cap {
            let excess = tail.len() - cap;
            tail.drain(..excess);
            omitted += excess as u64;
        }
    }
    let mut bytes: Vec<u8> = tail.into();
    if omitted > 0 {
        if let Some(newline) = bytes.iter().position(|b| *b == b'\n') {
            bytes.drain(..=newline);
            omitted += newline as u64 + 1;
        }
    }
    Ok(JobLog {
        text: String::from_utf8_lossy(&bytes).into_owned(),
        omitted_bytes: omitted,
    })
}

async fn download_log(url: Url, token: &str, cap: usize) -> Result<JobLog, String> {
    let res = get_following_redirects(url, token, "application/vnd.github+json").await?;
    read_tail(res, cap).await
}

pub async fn get_job_log(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    job_id: &str,
) -> Result<JobLog, String> {
    let job_id: u64 = job_id.parse().map_err(|_| "invalid job id")?;
    let gh = GhClient::new(host, token)?;
    let url = api_url(
        &gh,
        &format!("/repos/{owner}/{repo}/actions/jobs/{job_id}/logs"),
    )?;
    download_log(url, token, MAX_LOG_BYTES)
        .await
        .map_err(explain_log_error)
}

fn explain_log_error(err: String) -> String {
    let gone = [StatusCode::NOT_FOUND, StatusCode::GONE]
        .iter()
        .any(|status| err.starts_with(&format!("GitHub API error {status}")));
    if gone {
        "The log for this job is not available. GitHub deletes old logs, and a job that never \
         started has none."
            .to_string()
    } else {
        err
    }
}

/// GitHub's own `message` field from an error produced by `send_checked`, if there is one.
fn api_message(err: &str) -> Option<String> {
    let body = &err[err.find('{')?..];
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    value.get("message")?.as_str().map(str::to_string)
}

fn explain_rerun_error(err: String) -> String {
    let denied = [StatusCode::FORBIDDEN, StatusCode::NOT_FOUND]
        .iter()
        .any(|status| err.starts_with(&format!("GitHub API error {status}")));
    if !denied {
        return api_message(&err).unwrap_or(err);
    }
    let detail = api_message(&err).map(|m| format!(" GitHub says: {m}"));
    format!(
        "You don't have permission to re-run jobs in this repository. It needs write access.{}",
        detail.unwrap_or_default()
    )
}

pub async fn rerun_failed_jobs(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
    run_id: &str,
) -> Result<(), String> {
    let run_id: u64 = run_id.parse().map_err(|_| "invalid run id")?;
    let gh = GhClient::new(host, token)?;
    let path = format!("/repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs");
    send_checked(gh.post(&path))
        .await
        .map_err(explain_rerun_error)?;
    Ok(())
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// A one-response-per-connection HTTP server on localhost. Returns its base URL and the
    /// raw requests it received.
    pub(crate) fn serve(responses: Vec<String>) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for response in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap();
                log.lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&buf[..n]).to_lowercase());
                stream.write_all(response.as_bytes()).unwrap();
            }
        });
        (base, seen)
    }

    pub(crate) fn ok(body: &str) -> String {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    pub(crate) fn redirect(location: &str) -> String {
        format!(
            "HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        )
    }

    #[test]
    fn token_is_not_forwarded_to_the_signed_url_host() {
        let (storage, storage_seen) = serve(vec![ok("line one\n")]);
        let (api, api_seen) = serve(vec![redirect(&format!("{storage}/blob?sig=x"))]);
        let url = Url::parse(&format!("{api}/logs")).unwrap();

        let log = tauri::async_runtime::block_on(download_log(url, "secret", 1024)).unwrap();

        assert_eq!(log.text, "line one\n");
        assert_eq!(log.omitted_bytes, 0);
        assert!(api_seen.lock().unwrap()[0].contains("authorization: bearer secret"));
        assert!(!storage_seen.lock().unwrap()[0].contains("authorization"));
    }

    #[test]
    fn token_is_kept_for_a_redirect_on_the_same_origin() {
        let (api, seen) = serve(vec![redirect("/moved"), ok("x")]);
        let url = Url::parse(&format!("{api}/logs")).unwrap();

        tauri::async_runtime::block_on(download_log(url, "secret", 1024)).unwrap();

        assert!(seen.lock().unwrap()[1].contains("authorization: bearer secret"));
    }

    #[test]
    fn large_log_keeps_the_tail_from_a_line_start() {
        let (api, _) = serve(vec![ok("aaaa\nbbbb\ncccc\n")]);
        let url = Url::parse(&format!("{api}/logs")).unwrap();

        let log = tauri::async_runtime::block_on(download_log(url, "t", 7)).unwrap();

        assert_eq!(log.text, "cccc\n");
        assert_eq!(log.omitted_bytes, 10);
    }

    #[test]
    fn missing_log_is_explained() {
        let (api, _) = serve(vec![
            "HTTP/1.1 410 Gone\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
        ]);
        let url = Url::parse(&format!("{api}/logs")).unwrap();

        let err = tauri::async_runtime::block_on(download_log(url, "t", 7))
            .map_err(explain_log_error)
            .unwrap_err();

        assert!(err.contains("not available"), "{err}");
    }

    #[test]
    fn rerun_permission_error_is_clear() {
        let err = explain_rerun_error(
            r#"GitHub API error 403 Forbidden: {"message":"Must have admin rights"}"#.to_string(),
        );
        assert!(err.contains("write access"), "{err}");
        assert!(err.contains("Must have admin rights"), "{err}");
    }

    #[test]
    fn check_urls_are_classified() {
        let base = "https://github.com/o/r";
        assert_eq!(
            parse_check_url(&format!("{base}/actions/runs/1/job/22?pr=3")),
            Some(CheckRef::Job(22))
        );
        assert_eq!(
            parse_check_url(&format!("{base}/runs/33")),
            Some(CheckRef::CheckRun(33))
        );
        assert_eq!(parse_check_url("https://ci.example.com/build/abc"), None);
    }

    #[test]
    fn job_payload_maps_to_detail_with_steps() {
        let raw: RawJob = serde_json::from_value(serde_json::json!({
            "id": 2, "run_id": 1, "name": "test", "status": "in_progress", "conclusion": null,
            "html_url": "u", "started_at": null, "completed_at": null,
            "steps": [{"number": 1, "name": "Set up job", "status": "completed",
                       "conclusion": "success", "started_at": null, "completed_at": null}],
        }))
        .unwrap();
        let detail = CheckDetail::from(raw);
        let job = detail.job.unwrap();
        assert_eq!((job.id.as_str(), job.run_id.as_str()), ("2", "1"));
        assert_eq!(job.steps.len(), 1);
    }

    #[test]
    fn annotation_level_is_renamed() {
        let a: CheckAnnotation = serde_json::from_value(serde_json::json!({
            "path": "a.rs", "start_line": 1, "end_line": 2, "annotation_level": "failure",
            "title": null, "message": "boom",
        }))
        .unwrap();
        assert_eq!(serde_json::to_value(a).unwrap()["level"], "failure");
    }
}
