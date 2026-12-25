use super::client;
use super::etag;
use super::session::{self, Session};
use super::token_cache::TokenCache;
use crate::process_ext::NoWindowExt;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

const KEYRING_SERVICE: &str = "com.gitbud.app";
/// The default client ID, used unless the user configures their own in Settings. It is public,
/// not a secret: the device flow needs no client secret.
///
/// This is the GitHub CLI's OAuth App ("The \"GitHub CLI\" OAuth app" in cli/cli's
/// `internal/authflow/flow.go`). Its tokens don't expire. Tokens of an app that does hand out
/// expiring ones are refreshed (see `session.rs`). `scope` applies to OAuth Apps only, and the
/// broad `repo` scope is what private repositories require.
const DEFAULT_CLIENT_ID: &str = "178c6fc778ccc68e1d6a";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
    /// The account's commit-attributable email — its public GitHub email if set, otherwise
    /// the `login@users.noreply.github.com` fallback GitHub itself uses for commit
    /// attribution when no public email is available. Empty for accounts saved before this
    /// field existed; callers should fall back to the noreply address themselves in that case.
    #[serde(default)]
    pub email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCodeResponse {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u32,
    pub interval: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status")]
pub enum PollResult {
    /// `interval` is only set when GitHub answered `slow_down`: the interval it asked for, or
    /// 0 when it named none. The caller must then wait at least 5 seconds longer than before.
    #[serde(rename = "pending")]
    Pending { interval: Option<u32> },
    #[serde(rename = "success")]
    Success { account: Account },
    #[serde(rename = "denied")]
    Denied,
    #[serde(rename = "expired")]
    Expired,
}

fn config_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or("could not resolve config directory")?;
    let dir = base.join("gitbud");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn accounts_file() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("github_accounts.json"))
}

fn client_id_file() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("github_client_id.txt"))
}

pub fn get_client_id() -> Result<Option<String>, String> {
    let file = client_id_file()?;
    if !file.exists() {
        return Ok(Some(DEFAULT_CLIENT_ID.to_string()));
    }
    let contents = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let trimmed = contents.trim().to_string();
    Ok(Some(if trimmed.is_empty() {
        DEFAULT_CLIENT_ID.to_string()
    } else {
        trimmed
    }))
}

pub fn set_client_id(client_id: &str) -> Result<(), String> {
    fs::write(client_id_file()?, client_id.trim()).map_err(|e| e.to_string())
}

fn host_file() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("github_host.txt"))
}

/// GitHub host — "github.com" by default, or a GitHub Enterprise Server hostname.
pub fn get_host() -> Result<String, String> {
    let file = host_file()?;
    if !file.exists() {
        return Ok("github.com".to_string());
    }
    let contents = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let trimmed = contents.trim().to_string();
    Ok(if trimmed.is_empty() {
        "github.com".to_string()
    } else {
        trimmed
    })
}

pub fn set_host(host: &str) -> Result<(), String> {
    let trimmed = host
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    fs::write(host_file()?, trimmed).map_err(|e| e.to_string())?;
    TokenCache::global().clear();
    Ok(())
}

/// REST API base for a GitHub host: api.github.com for github.com itself, or
/// `https://{host}/api/v3` for GitHub Enterprise Server.
pub fn api_base(host: &str) -> String {
    if host == "github.com" {
        "https://api.github.com".to_string()
    } else {
        format!("https://{host}/api/v3")
    }
}

pub fn web_base(host: &str) -> String {
    format!("https://{host}")
}

/// GitHub Projects (v2) is GraphQL-only — there's no REST equivalent — so it needs a different
/// base URL than `api_base`'s REST root.
pub fn graphql_base(host: &str) -> String {
    if host == "github.com" {
        "https://api.github.com/graphql".to_string()
    } else {
        format!("https://{host}/api/graphql")
    }
}

pub fn list_accounts() -> Result<Vec<Account>, String> {
    let file = accounts_file()?;
    if !file.exists() {
        return Ok(Vec::new());
    }
    let contents = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    serde_json::from_str(&contents).map_err(|e| e.to_string())
}

fn save_accounts(accounts: &[Account]) -> Result<(), String> {
    let contents = serde_json::to_string_pretty(accounts).map_err(|e| e.to_string())?;
    fs::write(accounts_file()?, contents).map_err(|e| e.to_string())
}

fn read_keychain(login: &str) -> Result<String, String> {
    keyring::Entry::new(KEYRING_SERVICE, login)
        .and_then(|entry| entry.get_password())
        .map_err(|_| format!("GitHub sign-in for {login} is no longer available (its token is missing from the system keychain), please sign in again."))
}

fn write_keychain(login: &str, stored: &str) -> Result<(), String> {
    keyring::Entry::new(KEYRING_SERVICE, login)
        .and_then(|entry| entry.set_password(stored))
        .map_err(|e| format!("could not store token in OS keychain: {e}"))
}

/// The account's token, from memory after the first keychain read of the session. Blocking on
/// that first read, so async code must use `get_token_async`.
pub fn get_token(login: &str) -> Result<String, String> {
    TokenCache::global()
        .get_with(login, || Ok(session::load(login, &read_keychain(login)?)))
        .map(|secret| secret.expose().to_string())
}

/// `get_token` that never blocks an async worker: a cache hit returns directly, a miss reads the
/// keychain (which may open an OS prompt) on the blocking pool. An expiring token is renewed
/// first.
pub async fn get_token_async(login: &str) -> Result<String, String> {
    let token = match TokenCache::global().peek(login) {
        Some(cached) => cached?.expose().to_string(),
        None => {
            let login = login.to_string();
            tauri::async_runtime::spawn_blocking(move || get_token(&login))
                .await
                .map_err(|e| e.to_string())??
        }
    };
    if session::due(login).is_none() {
        return Ok(token);
    }
    renew(login, token).await
}

async fn renew(login: &str, token: String) -> Result<String, String> {
    // A refresh token works once, so only one renewal may run at a time.
    static RENEWING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = RENEWING.lock().await;
    let Some(old) = session::due(login) else {
        // Another request renewed it while this one waited.
        return get_token(login);
    };
    let url = format!("{}/login/oauth/access_token", web_base(&get_host()?));
    match session::refresh(&url, &old).await {
        Ok(new) => {
            let access = new.access_token.clone();
            let (owner, stored) = (login.to_string(), new.encode()?);
            // In memory first: the old refresh token is spent even if the keychain write fails.
            session::set(login, Some(new));
            TokenCache::global().put(login, &access);
            tauri::async_runtime::spawn_blocking(move || write_keychain(&owner, &stored))
                .await
                .map_err(|e| e.to_string())??;
            Ok(access)
        }
        Err(session::RefreshError::Refused) => Err(client::reject(&token)
            .unwrap_or_else(|| "GitHub sign-in expired, please sign in again.".to_string())),
        // Renewal starts early, so the current token usually outlives a short outage.
        Err(session::RefreshError::Unreachable(_)) if !old.expired() => Ok(token),
        Err(session::RefreshError::Unreachable(error)) => Err(error),
    }
}

/// Cheap existence check for `get_token`, used to prune accounts whose keychain entry has
/// gone missing (e.g. removed via Keychain Access, or restored from a backup on another
/// machine) before they can surface a confusing error in the UI.
pub fn has_token(login: &str) -> bool {
    get_token(login).is_ok()
}

pub fn remove_account(login: &str) -> Result<Vec<Account>, String> {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, login) {
        let _ = entry.delete_credential();
    }
    TokenCache::global().forget(login);
    session::set(login, None);
    etag::forget_account(login);
    let mut accounts = list_accounts()?;
    accounts.retain(|a| a.login != login);
    save_accounts(&accounts)?;
    Ok(accounts)
}

/// Overrides the commit-attributable name/email stored for an account — the same fields
/// `Account.name`/`Account.email` already feed into `user.name`/`user.email` when this account
/// is the active identity, so editing them here is all "editing the profile" needs to do; no
/// separate override field. Doesn't touch the keychain token.
pub fn update_commit_identity(
    login: &str,
    name: &str,
    email: &str,
) -> Result<Vec<Account>, String> {
    let mut accounts = list_accounts()?;
    let account = accounts
        .iter_mut()
        .find(|a| a.login == login)
        .ok_or_else(|| format!("No account for {login}"))?;
    account.name = {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    };
    account.email = email.trim().to_string();
    save_accounts(&accounts)?;
    Ok(accounts)
}

fn save_account(
    account: Account,
    token: &str,
    renewable: Option<Session>,
) -> Result<Vec<Account>, String> {
    let stored = match &renewable {
        Some(session) => session.encode()?,
        None => token.to_string(),
    };
    write_keychain(&account.login, &stored)?;
    session::set(&account.login, renewable);
    TokenCache::global().put(&account.login, token);

    let mut accounts = list_accounts()?;
    accounts.retain(|a| a.login != account.login);
    accounts.push(account);
    save_accounts(&accounts)?;
    Ok(accounts)
}

/// Fetches the account for a token and persists it (keychain + accounts.json). Shared by
/// both the device-flow success path and `gh` CLI token detection.
async fn complete_login(
    host: &str,
    token: &str,
    renewable: Option<Session>,
) -> Result<Account, String> {
    let user = client::http()
        .get(format!("{}/user", api_base(host)))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json::<GitHubUserResponse>()
        .await
        .map_err(|e| e.to_string())?;

    let email = user
        .email
        .filter(|e| !e.trim().is_empty())
        .unwrap_or_else(|| format!("{}@users.noreply.github.com", user.login));
    let account = Account {
        login: user.login,
        name: user.name,
        avatar_url: user.avatar_url,
        email,
    };
    save_account(account.clone(), token, renewable)?;
    Ok(account)
}

/// Looks for an existing `gh` CLI login (`gh auth token`) and, if found, adopts it as a
/// GitBud account — zero-config sign-in for developers who already use the GitHub CLI.
pub async fn detect_gh_cli() -> Result<Option<Account>, String> {
    let host = get_host()?;
    let mut cmd = std::process::Command::new("gh");
    cmd.args(["auth", "token"]).no_window();
    if host != "github.com" {
        cmd.args(["--hostname", &host]);
    }
    let output = cmd.output();

    let Ok(output) = output else { return Ok(None) };
    if !output.status.success() {
        return Ok(None);
    }
    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() {
        return Ok(None);
    }
    complete_login(&host, &token, None).await.map(Some)
}

pub async fn start_device_flow(host: &str, client_id: &str) -> Result<DeviceCodeResponse, String> {
    let res = client::http()
        .post(format!("{}/login/device/code", web_base(host)))
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id),
            ("scope", "repo read:public_key read:gpg_key"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !res.status().is_success() {
        return Err(format!(
            "GitHub device code request failed: {}",
            res.status()
        ));
    }
    res.json::<DeviceCodeResponse>()
        .await
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub(super) struct AccessTokenResponse {
    pub access_token: Option<String>,
    pub expires_in: Option<u64>,
    pub refresh_token: Option<String>,
    pub error: Option<String>,
    interval: Option<u32>,
}

impl AccessTokenResponse {
    /// What is needed to renew the token; `None` when it doesn't expire.
    pub fn session(&self, client_id: &str) -> Option<Session> {
        Some(Session {
            access_token: self.access_token.clone()?,
            expires_at: super::quota::now() + self.expires_in?,
            refresh_token: self.refresh_token.clone()?,
            client_id: client_id.to_string(),
        })
    }
}

#[derive(Debug, Deserialize)]
struct GitHubUserResponse {
    login: String,
    name: Option<String>,
    avatar_url: String,
    email: Option<String>,
}

/// Polls the token endpoint once. The caller (frontend) is responsible for waiting
/// `interval` seconds between calls and giving up after `expires_in`, so this never
/// blocks for long — it's a single request/response round trip.
pub async fn poll_device_flow(
    host: &str,
    client_id: &str,
    device_code: &str,
) -> Result<PollResult, String> {
    let url = format!("{}/login/oauth/access_token", web_base(host));
    let res = request_access_token(&url, client_id, device_code).await?;

    if let Some(token) = &res.access_token {
        let account = complete_login(host, token, res.session(client_id)).await?;
        return Ok(PollResult::Success { account });
    }
    poll_state(res)
}

async fn request_access_token(
    url: &str,
    client_id: &str,
    device_code: &str,
) -> Result<AccessTokenResponse, String> {
    client::http()
        .post(url)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json::<AccessTokenResponse>()
        .await
        .map_err(|e| e.to_string())
}

/// What a token response without a token means.
fn poll_state(res: AccessTokenResponse) -> Result<PollResult, String> {
    match res.error.as_deref() {
        Some("authorization_pending") => Ok(PollResult::Pending { interval: None }),
        Some("slow_down") => Ok(PollResult::Pending {
            interval: Some(res.interval.unwrap_or(0)),
        }),
        Some("expired_token") => Ok(PollResult::Expired),
        Some("access_denied") => Ok(PollResult::Denied),
        Some(other) => Err(format!("GitHub auth error: {other}")),
        None => Err("GitHub auth: no token and no error in response".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    #[test]
    fn slow_down_reports_the_new_interval() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, index| {
                let bodies = [
                    r#"{"error":"authorization_pending"}"#,
                    r#"{"error":"slow_down","interval":10}"#,
                    r#"{"error":"slow_down"}"#,
                ];
                Reply::json(200, bodies[index])
            })
            .await;
            let mut intervals = Vec::new();
            for _ in 0..3 {
                let res = request_access_token(&mock.url, "id", "code")
                    .await
                    .expect("request");
                if let Ok(PollResult::Pending { interval }) = poll_state(res) {
                    intervals.push(interval);
                }
            }
            assert_eq!(intervals, [None, Some(10), Some(0)]);
        });
    }

    #[test]
    fn api_base_uses_dotcom_api_host() {
        assert_eq!(api_base("github.com"), "https://api.github.com");
    }

    #[test]
    fn api_base_uses_enterprise_v3_path() {
        assert_eq!(
            api_base("git.company.com"),
            "https://git.company.com/api/v3"
        );
    }

    #[test]
    fn web_base_just_adds_scheme() {
        assert_eq!(web_base("github.com"), "https://github.com");
        assert_eq!(web_base("git.company.com"), "https://git.company.com");
    }

    #[test]
    fn graphql_base_uses_dotcom_graphql_host() {
        assert_eq!(graphql_base("github.com"), "https://api.github.com/graphql");
    }

    #[test]
    fn graphql_base_uses_enterprise_path() {
        assert_eq!(
            graphql_base("git.company.com"),
            "https://git.company.com/api/graphql"
        );
    }
}
