//! One cheap "did anything change" query for every open PR of a repository, so polling costs one
//! request however many PRs are open. The frontend compares the result with the previous one and
//! refetches only what changed. `updatedAt` alone is not enough: CI results (and some review
//! state) change without bumping it.

use serde::{Deserialize, Serialize};

use super::client::GhClient;

/// 100 PRs per page; past 1000 open PRs the result is marked incomplete.
const MAX_PAGES: usize = 10;

const QUERY: &str = r#"
query($owner: String!, $repo: String!, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, first: 100, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        updatedAt
        headRefOid
        baseRefOid
        isDraft
        mergeable
        reviewDecision
        comments { totalCount }
        reviews { totalCount }
        reviewThreads { totalCount }
        commits(last: 1) {
          nodes { commit { statusCheckRollup { state contexts { totalCount } } } }
        }
      }
    }
  }
}
"#;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PrFingerprint {
    pub number: u64,
    pub updated_at: String,
    pub head_sha: String,
    pub base_sha: String,
    pub draft: bool,
    pub mergeable: String,
    pub review_decision: Option<String>,
    /// GitHub's rollup of check runs and commit statuses; `None` when the commit has neither.
    pub ci_state: Option<String>,
    pub ci_count: u64,
    pub comment_count: u64,
    pub review_count: u64,
    pub thread_count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PrFingerprints {
    pub prs: Vec<PrFingerprint>,
    /// False when there are more open PRs than were read, so a missing one may just be cut off.
    pub complete: bool,
}

#[derive(Deserialize)]
struct Data {
    repository: Option<Repository>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Repository {
    pull_requests: Connection,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Connection {
    page_info: PageInfo,
    nodes: Vec<Node>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageInfo {
    has_next_page: bool,
    end_cursor: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Count {
    total_count: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Node {
    number: u64,
    updated_at: String,
    head_ref_oid: String,
    base_ref_oid: String,
    is_draft: bool,
    mergeable: String,
    review_decision: Option<String>,
    comments: Count,
    reviews: Option<Count>,
    review_threads: Count,
    commits: Commits,
}

#[derive(Deserialize)]
struct Commits {
    nodes: Vec<CommitNode>,
}

#[derive(Deserialize)]
struct CommitNode {
    commit: Commit,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    status_check_rollup: Option<Rollup>,
}

#[derive(Deserialize)]
struct Rollup {
    state: String,
    contexts: Count,
}

impl From<Node> for PrFingerprint {
    fn from(node: Node) -> Self {
        let rollup = node
            .commits
            .nodes
            .into_iter()
            .next()
            .and_then(|n| n.commit.status_check_rollup);
        PrFingerprint {
            number: node.number,
            updated_at: node.updated_at,
            head_sha: node.head_ref_oid,
            base_sha: node.base_ref_oid,
            draft: node.is_draft,
            mergeable: node.mergeable,
            review_decision: node.review_decision,
            ci_count: rollup.as_ref().map_or(0, |r| r.contexts.total_count),
            ci_state: rollup.map(|r| r.state),
            comment_count: node.comments.total_count,
            review_count: node.reviews.map_or(0, |r| r.total_count),
            thread_count: node.review_threads.total_count,
        }
    }
}

async fn fetch(gh: &GhClient, owner: &str, repo: &str) -> Result<PrFingerprints, String> {
    let mut prs = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_PAGES {
        let variables = serde_json::json!({ "owner": owner, "repo": repo, "cursor": cursor });
        let data: Data = gh.graphql(QUERY, variables).await?;
        let connection = data.repository.ok_or("repository not found")?.pull_requests;
        prs.extend(connection.nodes.into_iter().map(PrFingerprint::from));
        cursor = connection.page_info.end_cursor;
        if !connection.page_info.has_next_page {
            return Ok(PrFingerprints {
                prs,
                complete: true,
            });
        }
    }
    Ok(PrFingerprints {
        prs,
        complete: false,
    })
}

pub async fn list_pr_fingerprints(
    host: &str,
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<PrFingerprints, String> {
    fetch(&GhClient::new(host, token)?, owner, repo).await
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    fn page(number: u64, next: bool) -> String {
        format!(
            r#"{{"data":{{"repository":{{"pullRequests":{{
                "pageInfo":{{"hasNextPage":{next},"endCursor":"c{number}"}},
                "nodes":[{{"number":{number},"updatedAt":"t","headRefOid":"h","baseRefOid":"b",
                    "isDraft":false,"mergeable":"MERGEABLE","reviewDecision":null,
                    "comments":{{"totalCount":1}},"reviews":{{"totalCount":2}},
                    "reviewThreads":{{"totalCount":3}},
                    "commits":{{"nodes":[{{"commit":{{"statusCheckRollup":
                        {{"state":"PENDING","contexts":{{"totalCount":4}}}}}}}}]}}}}]}}}}}}}}"#
        )
    }

    #[test]
    fn follows_the_cursor_past_one_page() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, index| match index {
                0 => Reply::json(200, &page(1, true)),
                _ => Reply::json(200, &page(2, false)),
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "fingerprint-token");
            let result = fetch(&gh, "o", "r").await.expect("fingerprints");
            assert!(result.complete);
            assert_eq!(
                result.prs.iter().map(|p| p.number).collect::<Vec<_>>(),
                [1, 2]
            );
            assert_eq!(result.prs[0].ci_state.as_deref(), Some("PENDING"));
            assert_eq!(result.prs[0].ci_count, 4);
            let second = &mock.requests()[1];
            assert_eq!(second.method, "POST");
            assert!(second.body.contains(r#""cursor":"c1""#));
        });
    }
}
