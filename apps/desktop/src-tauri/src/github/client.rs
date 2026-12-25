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
fn send_err(err: reqwest::Error) -> String {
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

/// How long to back off before retrying, if `res` looks like a GitHub rate limit response:
/// primary (429, or 403 with `X-RateLimit-Remaining: 0`) or secondary (403 with `Retry-After`,
/// GitHub's signal for "too many requests too fast", distinct from the hourly primary limit).
/// `None` for anything else, including a plain permission-denied 403, which must not be retried.
fn rate_limit_wait(res: &reqwest::Response) -> Option<Duration> {
    let status = res.status();
    if status != StatusCode::TOO_MANY_REQUESTS && status != StatusCode::FORBIDDEN {
        return None;
    }
    let header = |name: &str| res.headers().get(name).and_then(|v| v.to_str().ok());

    if let Some(secs) = header("retry-after").and_then(|s| s.parse::<u64>().ok()) {
        return Some(Duration::from_secs(secs.min(60)));
    }
    if header("x-ratelimit-remaining") == Some("0") {
        if let Some(reset) = header("x-ratelimit-reset").and_then(|s| s.parse::<i64>().ok()) {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            return Some(Duration::from_secs((reset - now).clamp(1, 60) as u64));
        }
    }
    // A 429 with no informative headers at all still deserves one short backoff rather than an
    // immediate raw error; a 403 with neither header is a normal permission failure.
    (status == StatusCode::TOO_MANY_REQUESTS).then(|| Duration::from_secs(2))
}

/// Sends `builder`, transparently backing off and retrying on a GitHub rate limit, and turns a
/// non-success status into an `Err`.
pub(super) async fn send_checked(
    builder: reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    check(send_with_retry(builder).await?).await
}

/// A 401 means the token was revoked or is invalid: drop it from the cache, tell the frontend
/// (once), and report which account has to sign in again.
fn reject_token(authorization: Option<&str>) -> Option<String> {
    let token = authorization?.strip_prefix("Bearer ")?;
    let cache = TokenCache::global();
    for login in cache.reject(token) {
        events::emit(events::AUTH_EXPIRED, serde_json::json!({ "login": login }));
    }
    let login = cache.login_for(token)?;
    Some(format!(
        "GitHub sign-in for {login} is no longer valid (GitHub rejected its token), please sign in again."
    ))
}

/// The retry-on-rate-limit loop behind `send_checked`, split out so callers that need to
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
    // Only GETs of a known account are revalidated: the account is part of the cache key.
    let account = authorization
        .as_deref()
        .and_then(|a| a.strip_prefix("Bearer "))
        .and_then(|token| TokenCache::global().login_for(token))
        .filter(|_| request.method() == Method::GET);
    let conditional = match account {
        Some(account) => Some(Conditional::prepare(account, &mut request).await),
        None => None,
    };
    let res = execute(client, request, authorization.as_deref()).await?;
    match conditional {
        Some(conditional) => conditional.apply(res).await,
        None => Ok(res),
    }
}

async fn execute(
    client: reqwest::Client,
    mut next: reqwest::Request,
    authorization: Option<&str>,
) -> Result<reqwest::Response, String> {
    let mut attempt = 0;
    loop {
        let retry = next.try_clone();
        let res = client.execute(next).await.map_err(send_err)?;
        if res.status() == StatusCode::UNAUTHORIZED {
            if let Some(message) = reject_token(authorization) {
                return Err(message);
            }
        }
        if attempt >= MAX_RATE_LIMIT_RETRIES {
            return Ok(res);
        }
        let (Some(wait), Some(retry)) = (rate_limit_wait(&res), retry) else {
            return Ok(res);
        };
        tokio::time::sleep(wait).await;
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
}
