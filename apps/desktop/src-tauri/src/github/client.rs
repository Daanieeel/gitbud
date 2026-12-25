//! The GitHub REST/GraphQL client: one process-wide `reqwest::Client` (so connections are kept
//! alive and reused), and the send path every request goes through.

use std::sync::OnceLock;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT as UA};
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};

use super::auth::{api_base, graphql_base};
use super::etag::Conditional;
use super::events;
use super::quota::{self, Budget, Gate, Priority};
use super::token_cache::TokenCache;

pub(super) const USER_AGENT: &str = "GitBud";

/// The one HTTP client of the process. It carries no credentials: `Authorization` is set per
/// request, so one connection pool serves every account and host.
pub(super) fn http() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        let mut headers = HeaderMap::new();
        headers.insert(
            ACCEPT,
            HeaderValue::from_static("application/vnd.github+json"),
        );
        headers.insert(UA, HeaderValue::from_static(USER_AGENT));
        reqwest::Client::builder()
            .default_headers(headers)
            // Unset by default, reqwest waits on the OS-level TCP timeout (often 20s+) before
            // surfacing a connect failure, which delays the offline banner on the very first
            // request after losing connectivity.
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_default()
    })
}

/// Reqwest's default `Display` for connection-level failures is a nested chain like
/// "error sending request for url (...): error trying to connect: dns error: ...", readable to
/// a developer, not a user. Collapse those into one plain sentence; anything else falls back to
/// the raw message.
pub(super) fn send_err(err: reqwest::Error) -> String {
    if err.is_timeout() {
        "GitHub request timed out, check your internet connection.".to_string()
    } else if err.is_connect() {
        "Couldn't connect to GitHub, check your internet connection.".to_string()
    } else {
        err.to_string()
    }
}

/// A REST client bound to one GitHub host (github.com or a GHES instance) and one token.
/// `get`/`post`/`put` take a path relative to the API base, e.g. "/repos/{owner}/{repo}/pulls".
pub(super) struct GhClient {
    token: String,
    base: String,
    graphql: String,
}

impl GhClient {
    pub(super) fn new(host: &str, token: &str) -> Result<Self, String> {
        Ok(Self {
            token: token.to_string(),
            base: api_base(host),
            graphql: graphql_base(host),
        })
    }

    /// A client pointed at a local mock server.
    #[cfg(test)]
    pub(super) fn with_base(base: &str, token: &str) -> Self {
        Self {
            token: token.to_string(),
            base: base.to_string(),
            graphql: format!("{base}/graphql"),
        }
    }

    pub(super) fn base(&self) -> &str {
        &self.base
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn request(&self, method: Method, url: impl reqwest::IntoUrl) -> reqwest::RequestBuilder {
        let builder = http().request(method, url);
        match HeaderValue::from_str(&format!("Bearer {}", self.token)) {
            Ok(mut value) => {
                value.set_sensitive(true);
                builder.header(AUTHORIZATION, value)
            }
            // A token that can't be a header value can't be valid; GitHub answers 401.
            Err(_) => builder,
        }
    }

    pub(super) fn get(&self, path: &str) -> reqwest::RequestBuilder {
        self.request(Method::GET, self.url(path))
    }

    pub(super) fn post(&self, path: &str) -> reqwest::RequestBuilder {
        self.request(Method::POST, self.url(path))
    }

    pub(super) fn put(&self, path: &str) -> reqwest::RequestBuilder {
        self.request(Method::PUT, self.url(path))
    }

    pub(super) fn patch(&self, path: &str) -> reqwest::RequestBuilder {
        self.request(Method::PATCH, self.url(path))
    }

    pub(super) fn delete(&self, path: &str) -> reqwest::RequestBuilder {
        self.request(Method::DELETE, self.url(path))
    }

    /// For absolute URLs that aren't a plain path under the API base.
    pub(super) fn get_url(&self, url: reqwest::Url) -> reqwest::RequestBuilder {
        self.request(Method::GET, url)
    }

    pub(super) fn post_url(&self, url: reqwest::Url) -> reqwest::RequestBuilder {
        self.request(Method::POST, url)
    }

    /// `query`/`variables` go straight to the GraphQL endpoint. Unlike REST, GraphQL returns 200
    /// even on a semantic failure, with the problem described in an `errors` array instead, so
    /// that has to be checked explicitly.
    pub(super) async fn graphql<T: for<'de> Deserialize<'de>>(
        &self,
        query: &str,
        variables: serde_json::Value,
    ) -> Result<T, String> {
        #[derive(Serialize)]
        struct Body<'a> {
            query: &'a str,
            variables: serde_json::Value,
        }
        #[derive(Deserialize)]
        struct GraphQlError {
            message: String,
        }
        #[derive(Deserialize)]
        struct GraphQlResponse<T> {
            data: Option<T>,
            #[serde(default)]
            errors: Vec<GraphQlError>,
        }

        let res = send_checked(
            self.request(Method::POST, self.graphql.as_str())
                .json(&Body { query, variables }),
        )
        .await?;
        let parsed: GraphQlResponse<T> = res.json().await.map_err(|e| e.to_string())?;
        if !parsed.errors.is_empty() {
            let messages: Vec<String> = parsed.errors.into_iter().map(|e| e.message).collect();
            return Err(messages.join("; "));
        }
        parsed
            .data
            .ok_or_else(|| "GraphQL response had no data".to_string())
    }
}

pub(super) async fn check(res: reqwest::Response) -> Result<reqwest::Response, String> {
    if res.status().is_success() {
        Ok(res)
    } else {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        Err(format!("GitHub API error {status}: {body}"))
    }
}

const MAX_RATE_LIMIT_RETRIES: u32 = 3;

/// Sends `builder` within the rate limit budget (see `quota.rs`) and turns a non-success status
/// into an `Err`.
pub(super) async fn send_checked(
    builder: reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    check(send_with_retry(builder).await?).await
}

/// A 401 means the token was revoked or is invalid: drop it from the cache, tell the frontend
/// (once), and report which account has to sign in again.
fn reject_token(authorization: Option<&str>) -> Option<String> {
    reject(authorization?.strip_prefix("Bearer ")?)
}

/// `reject_token` for a bare token.
pub(super) fn reject(token: &str) -> Option<String> {
    let cache = TokenCache::global();
    for login in cache.reject(token) {
        events::emit(events::AUTH_EXPIRED, serde_json::json!({ "login": login }));
    }
    let login = cache.login_for(token)?;
    Some(format!(
        "GitHub sign-in for {login} is no longer valid (GitHub rejected its token), please sign in again."
    ))
}

/// Everything behind `send_checked` but the status check, split out so callers that need to
/// inspect the raw status themselves (e.g. `delete_branch`'s "already gone" 422) can do so
/// before it's turned into an `Err`.
pub(super) async fn send_with_retry(
    builder: reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    let (client, request) = builder.build_split();
    let mut request = request.map_err(send_err)?;
    let authorization = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let login = authorization
        .as_deref()
        .and_then(|a| a.strip_prefix("Bearer "))
        .and_then(|token| TokenCache::global().login_for(token));
    let budget = budget_of(request.url(), login.as_deref());
    // Only GETs of a known account are revalidated: the account is part of the cache key.
    let conditional = match login.filter(|_| request.method() == Method::GET) {
        Some(account) => Some(Conditional::prepare(account, &mut request).await),
        None => None,
    };
    let res = execute(client, request, authorization.as_deref(), budget).await?;
    match conditional {
        Some(conditional) => conditional.apply(res).await,
        None => Ok(res),
    }
}

fn budget_of(url: &reqwest::Url, account: Option<&str>) -> Budget {
    let host = url.host_str().unwrap_or_default();
    let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
    let resources = [
        (url.path().ends_with("/graphql"), "graphql"),
        (url.path().contains("/search/"), "search"),
        (true, "core"),
    ];
    let resource = resources.into_iter().find(|(is, _)| *is).map(|(_, r)| r);
    Budget {
        host: format!("{host}{port}"),
        account: account.unwrap_or_default().to_string(),
        resource: resource.unwrap_or("core").to_string(),
    }
}

/// For a 403/429: how long it asks to wait, if it is a rate limit at all. A 403 without the
/// usual headers is a plain permission failure unless its body names a rate limit, so the body
/// is read and the response rebuilt around it.
async fn rate_limit_of(res: reqwest::Response) -> Result<(reqwest::Response, Option<u64>), String> {
    let status = res.status();
    if status != StatusCode::TOO_MANY_REQUESTS && status != StatusCode::FORBIDDEN {
        return Ok((res, None));
    }
    let headers = res.headers().clone();
    let is_429 = status == StatusCode::TOO_MANY_REQUESTS;
    if let Some(wait) = quota::pause_secs(&headers, is_429, quota::now()) {
        return Ok((res, Some(wait)));
    }
    let body = res.bytes().await.map_err(send_err)?.to_vec();
    let is_limit = String::from_utf8_lossy(&body)
        .to_lowercase()
        .contains("rate limit");
    let wait = quota::pause_secs(&headers, is_limit, quota::now());
    let mut rebuilt = http::Response::new(body);
    *rebuilt.status_mut() = status;
    *rebuilt.headers_mut() = headers;
    Ok((reqwest::Response::from(rebuilt), wait))
}

/// One request through the gate: waits for a slot, records the quota, and on a rate limit
/// pauses the host. Only user-initiated requests retry, and only after a short wait; the slot
/// is released while waiting.
async fn execute(
    client: reqwest::Client,
    mut next: reqwest::Request,
    authorization: Option<&str>,
    budget: Budget,
) -> Result<reqwest::Response, String> {
    let gate = Gate::global();
    let priority = quota::current_priority();
    let mut attempt = 0;
    loop {
        if let Some(wait) = gate.admit(&budget, priority, quota::now())? {
            tokio::time::sleep(wait).await;
            continue;
        }
        let permit = gate.acquire(priority).await;
        // A pause may have started while this request was queued.
        if let Some(wait) = gate.admit(&budget, priority, quota::now())? {
            drop(permit);
            tokio::time::sleep(wait).await;
            continue;
        }
        let retry = next.try_clone();
        let res = client.execute(next).await.map_err(send_err)?;
        drop(permit);
        if res.status() == StatusCode::UNAUTHORIZED {
            if let Some(message) = reject_token(authorization) {
                return Err(message);
            }
        }
        gate.record(&budget, res.headers(), quota::now());
        let (res, wait) = rate_limit_of(res).await?;
        let Some(wait) = wait else {
            return Ok(res);
        };
        gate.pause(&budget.host, wait, quota::now());
        let may_retry = priority == Priority::Interactive
            && wait <= quota::MAX_INTERACTIVE_WAIT_SECS
            && attempt < MAX_RATE_LIMIT_RETRIES;
        let (true, Some(retry)) = (may_retry, retry) else {
            return Err(quota::limit_message(wait));
        };
        tokio::time::sleep(Duration::from_secs(wait)).await;
        next = retry;
        attempt += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    #[test]
    fn connections_are_reused_across_clients_with_their_own_tokens() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, _| Reply::json(200, "{}")).await;
            for token in ["reuse-a", "reuse-b", "reuse-a"] {
                let gh = GhClient::with_base(&mock.url, token);
                let res = send_checked(gh.get("/x")).await.expect("request");
                res.bytes().await.expect("body");
            }
            assert_eq!(mock.connections(), 1);
            let sent: Vec<String> = mock
                .requests()
                .iter()
                .map(|r| r.headers["authorization"].clone())
                .collect();
            assert_eq!(sent, ["Bearer reuse-a", "Bearer reuse-b", "Bearer reuse-a"]);
        });
    }

    #[test]
    fn unauthorized_clears_the_cached_token() {
        tauri::async_runtime::block_on(async {
            let mock =
                Mock::start(|_, _| Reply::json(401, r#"{"message":"Bad credentials"}"#)).await;
            let cache = TokenCache::global();
            cache.put("revoked-user", "revoked-token");
            let gh = GhClient::with_base(&mock.url, "revoked-token");
            let error = send_checked(gh.get("/x")).await.err().unwrap_or_default();
            assert!(error.contains("revoked-user"), "{error}");
            assert!(error.contains("please sign in again"), "{error}");
            assert!(matches!(cache.peek("revoked-user"), Some(Err(_))));
        });
    }

    #[test]
    fn a_rate_limit_pauses_the_host_for_background_requests() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, _| {
                Reply::json(
                    403,
                    r#"{"message":"You have exceeded a secondary rate limit"}"#,
                )
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "limited-token");
            let first = send_checked(gh.get("/x")).await.err().unwrap_or_default();
            assert!(first.contains("GitHub rate limit reached"), "{first}");
            let background = quota::with_priority(Some(true), send_checked(gh.get("/y"))).await;
            assert!(background.is_err_and(|e| e.starts_with("Skipped background")));
            assert!(send_checked(gh.get("/z")).await.is_err());
            assert_eq!(mock.requests().len(), 1);
        });
    }

    #[test]
    fn a_short_429_is_retried_for_the_user() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, index| match index {
                0 => Reply::json(429, "{}").header("retry-after", 1),
                _ => Reply::json(200, "{}"),
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "retry-token");
            assert!(send_checked(gh.get("/x")).await.is_ok());
            assert_eq!(mock.requests().len(), 2);
        });
    }

    #[test]
    fn the_reserve_stops_background_requests_only() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, _| {
                Reply::json(200, "{}")
                    .header("x-ratelimit-limit", 5000)
                    .header("x-ratelimit-remaining", 100)
                    .header("x-ratelimit-reset", quota::now() + 600)
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "reserve-token");
            assert!(send_checked(gh.get("/x")).await.is_ok());
            let background = quota::with_priority(Some(true), send_checked(gh.get("/x"))).await;
            assert!(background.is_err());
            assert!(send_checked(gh.get("/x")).await.is_ok());
            assert_eq!(mock.requests().len(), 2);
        });
    }

    #[test]
    fn a_plain_403_is_not_a_rate_limit() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, _| Reply::json(403, r#"{"message":"Forbidden"}"#)).await;
            let gh = GhClient::with_base(&mock.url, "plain-token");
            let error = send_checked(gh.get("/x")).await.err().unwrap_or_default();
            assert!(
                error.contains("403") && error.contains("Forbidden"),
                "{error}"
            );
            assert!(send_checked(gh.get("/x")).await.is_err());
            assert_eq!(mock.requests().len(), 2);
        });
    }
}
