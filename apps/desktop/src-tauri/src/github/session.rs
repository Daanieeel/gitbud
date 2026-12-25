//! Tokens that expire. GitHub gives them a refresh token, which is kept with the access token in
//! the keychain entry (as JSON; a token that doesn't expire is stored as is) and swapped for a new
//! pair shortly before the access token runs out.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, OnceLock};

use serde::{Deserialize, Serialize};

use super::auth::AccessTokenResponse;
use super::client;
use super::quota::now;

/// Renew this long before expiry, so a token never runs out during a request.
const RENEW_MARGIN_SECS: u64 = 5 * 60;

/// Holds secrets, so it deliberately doesn't implement `Debug`.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub(super) struct Session {
    pub access_token: String,
    /// Unix seconds.
    pub expires_at: u64,
    pub refresh_token: String,
    /// The app the token belongs to: only that one can renew it.
    pub client_id: String,
}

impl Session {
    pub fn encode(&self) -> Result<String, String> {
        serde_json::to_string(self).map_err(|e| e.to_string())
    }

    pub fn expired(&self) -> bool {
        self.expires_at <= now()
    }
}

pub(super) enum RefreshError {
    /// GitHub said no: only signing in again helps.
    Refused,
    /// GitHub couldn't be asked.
    Unreachable(String),
}

fn sessions() -> MutexGuard<'static, HashMap<String, Session>> {
    static SESSIONS: OnceLock<Mutex<HashMap<String, Session>>> = OnceLock::new();
    SESSIONS
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|p| p.into_inner())
}

pub(super) fn set(login: &str, session: Option<Session>) {
    match session {
        Some(session) => sessions().insert(login.to_string(), session),
        None => sessions().remove(login),
    };
}

/// Takes in a keychain entry and returns the access token in it.
pub(super) fn load(login: &str, stored: &str) -> String {
    let session: Option<Session> = serde_json::from_str(stored).ok();
    let token = session
        .as_ref()
        .map_or(stored, |s| s.access_token.as_str())
        .to_string();
    set(login, session);
    token
}

/// The session of `login`, if its token has to be renewed now.
pub(super) fn due(login: &str) -> Option<Session> {
    sessions()
        .get(login)
        .filter(|s| s.expires_at <= now() + RENEW_MARGIN_SECS)
        .cloned()
}

/// Swaps the refresh token for a new pair. Tokens from the device flow need no client secret.
pub(super) async fn refresh(url: &str, old: &Session) -> Result<Session, RefreshError> {
    let unreachable = |e| RefreshError::Unreachable(client::send_err(e));
    let res = client::http()
        .post(url)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", old.client_id.as_str()),
            ("grant_type", "refresh_token"),
            ("refresh_token", old.refresh_token.as_str()),
        ])
        .send()
        .await
        .map_err(unreachable)?;
    if res.status().is_server_error() || res.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(RefreshError::Unreachable(format!(
            "GitHub could not renew the sign-in: {}",
            res.status()
        )));
    }
    let answer: AccessTokenResponse = res.json().await.map_err(unreachable)?;
    answer.session(&old.client_id).ok_or(RefreshError::Refused)
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    fn session(expires_at: u64) -> Session {
        Session {
            access_token: "old".into(),
            expires_at,
            refresh_token: "r1".into(),
            client_id: "app".into(),
        }
    }

    #[test]
    fn keychain_entries_hold_a_plain_token_or_a_session() {
        assert_eq!(load("session-plain", "gho_plain"), "gho_plain");
        assert!(due("session-plain").is_none());

        let stored = session(now() + 60).encode().expect("encode");
        assert_eq!(load("session-expiring", &stored), "old");
        assert!(due("session-expiring").is_some());

        let stored = session(now() + 3600).encode().expect("encode");
        assert_eq!(load("session-fresh", &stored), "old");
        assert!(due("session-fresh").is_none());
    }

    #[test]
    fn refresh_swaps_the_pair_and_tells_a_refusal_from_an_outage() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, index| match index {
                0 => Reply::json(
                    200,
                    r#"{"access_token":"new","expires_in":28800,"refresh_token":"r2"}"#,
                ),
                1 => Reply::json(200, r#"{"error":"bad_refresh_token"}"#),
                _ => Reply::json(502, "{}"),
            })
            .await;
            let old = session(now());
            let new = refresh(&mock.url, &old).await.ok().expect("new session");
            assert_eq!(new.access_token, "new");
            assert_eq!(new.refresh_token, "r2");
            assert_eq!(new.client_id, "app");
            assert!(!new.expired());
            assert!(mock.requests()[0].body.contains("refresh_token=r1"));

            let refused = refresh(&mock.url, &old).await;
            assert!(matches!(refused, Err(RefreshError::Refused)));
            let outage = refresh(&mock.url, &old).await;
            assert!(matches!(outage, Err(RefreshError::Unreachable(_))));
        });
    }
}
