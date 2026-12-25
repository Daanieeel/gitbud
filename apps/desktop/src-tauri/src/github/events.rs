//! Messages from the GitHub client to the frontend. The app installs the sender at startup.

use std::sync::OnceLock;

type Notifier = Box<dyn Fn(&'static str, serde_json::Value) + Send + Sync>;

static NOTIFIER: OnceLock<Notifier> = OnceLock::new();

/// GitHub rejected an account's token; payload `{ "login": ... }`. Sent once per rejection.
pub const AUTH_EXPIRED: &str = "github-auth-expired";
/// The rate limit pause or low-quota state changed; payload `{ "paused_until", "low_until" }`.
pub const RATE_LIMIT: &str = "github-rate-limit";

/// GitHub reported a change to the watched PR; payload `{ "repo_path", "number" }`.
pub const PR_CHANGED: &str = "github-pr-changed";

pub fn set_notifier(notify: impl Fn(&'static str, serde_json::Value) + Send + Sync + 'static) {
    let _ = NOTIFIER.set(Box::new(notify));
}

pub(super) fn emit(event: &'static str, payload: serde_json::Value) {
    if let Some(notify) = NOTIFIER.get() {
        notify(event, payload);
    }
}
