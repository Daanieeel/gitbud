//! GitHub rate limit budget. Every response's `x-ratelimit-*` headers are recorded; background
//! polls stop at a reserve that only user-initiated requests may use; a rate limit answer pauses
//! the whole host; and only a few requests are in flight at once.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::HeaderMap;
use serde::Serialize;
use tokio::sync::{Semaphore, SemaphorePermit};

use super::events;

const MAX_CONCURRENT: usize = 6;
/// Background polls can't take every slot away from what the user is waiting on.
const MAX_CONCURRENT_BACKGROUND: usize = 3;
/// The share of the hourly quota kept for user-initiated requests.
const RESERVE_PERCENT: u64 = 10;
/// The longest pause a user-initiated request sits out silently; beyond it, the user is told.
pub(super) const MAX_INTERACTIVE_WAIT_SECS: u64 = 10;
/// What GitHub asks for after a secondary rate limit that names no `Retry-After`.
const DEFAULT_PAUSE_SECS: u64 = 60;
/// Start of the message of a background request that was not sent.
const SKIPPED: &str = "Skipped background GitHub request";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Priority {
    Interactive,
    Background,
}

tokio::task_local! {
    static PRIORITY: Priority;
}

pub(super) fn current_priority() -> Priority {
    PRIORITY.try_with(|p| *p).unwrap_or(Priority::Interactive)
}

/// Runs `request` as a background poll when `background` is `Some(true)`, and as a
/// user-initiated request (the safe default) otherwise.
pub async fn with_priority<F: Future>(background: Option<bool>, request: F) -> F::Output {
    let priority = if background == Some(true) {
        Priority::Background
    } else {
        Priority::Interactive
    };
    PRIORITY.scope(priority, request).await
}

/// Who a request's budget belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct Budget {
    pub host: String,
    pub account: String,
    pub resource: String,
}

#[derive(Debug, Clone, Copy)]
struct Quota {
    limit: u64,
    remaining: u64,
    reset: u64,
}

impl Quota {
    fn in_reserve(&self, now: u64) -> bool {
        self.reset > now && self.remaining <= self.limit * RESERVE_PERCENT / 100
    }
}

/// What the frontend needs to slow down and say why. Times are Unix milliseconds.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub(super) struct Snapshot {
    paused_until: Option<u64>,
    low_until: Option<u64>,
}

#[derive(Default)]
struct State {
    quotas: HashMap<Budget, Quota>,
    paused: HashMap<String, u64>,
    announced: Snapshot,
}

pub(super) struct Gate {
    state: Mutex<State>,
    all: Semaphore,
    background: Semaphore,
}

/// Held while a request is in flight.
pub(super) struct Permit<'a> {
    _background: Option<SemaphorePermit<'a>>,
    _all: Option<SemaphorePermit<'a>>,
}

pub(super) fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn minutes(secs: u64) -> String {
    match secs.div_ceil(60) {
        0 | 1 => "1 minute".to_string(),
        n => format!("{n} minutes"),
    }
}

pub(super) fn limit_message(wait_secs: u64) -> String {
    format!(
        "GitHub rate limit reached. Try again in {}.",
        minutes(wait_secs)
    )
}

fn header_number(headers: &HeaderMap, name: &str) -> Option<u64> {
    headers.get(name)?.to_str().ok()?.parse().ok()
}

/// How long a rate limit answer asks to wait. `is_limit` says whether a 403/429 without any
/// helpful header is still known to be a rate limit (429, or its body says so).
pub(super) fn pause_secs(headers: &HeaderMap, is_limit: bool, now: u64) -> Option<u64> {
    if let Some(secs) = header_number(headers, "retry-after") {
        return Some(secs);
    }
    if header_number(headers, "x-ratelimit-remaining") == Some(0) {
        if let Some(reset) = header_number(headers, "x-ratelimit-reset") {
            return Some(reset.saturating_sub(now).max(1));
        }
    }
    is_limit.then_some(DEFAULT_PAUSE_SECS)
}

impl Gate {
    pub(super) fn new() -> Self {
        Gate {
            state: Mutex::default(),
            all: Semaphore::new(MAX_CONCURRENT),
            background: Semaphore::new(MAX_CONCURRENT_BACKGROUND),
        }
    }

    pub(super) fn global() -> &'static Gate {
        static GATE: OnceLock<Gate> = OnceLock::new();
        GATE.get_or_init(Gate::new)
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Whether a request may be sent now: `Ok(None)` yes, `Ok(Some(wait))` after waiting,
    /// `Err` not at all.
    pub(super) fn admit(
        &self,
        budget: &Budget,
        priority: Priority,
        now: u64,
    ) -> Result<Option<Duration>, String> {
        let state = self.lock();
        let paused = state.paused.get(&budget.host).filter(|until| **until > now);
        if let Some(until) = paused {
            let wait = until - now;
            return match priority {
                Priority::Background => Err(format!("{SKIPPED}: rate limit pause.")),
                Priority::Interactive if wait <= MAX_INTERACTIVE_WAIT_SECS => {
                    Ok(Some(Duration::from_secs(wait)))
                }
                Priority::Interactive => Err(limit_message(wait)),
            };
        }
        let low = state.quotas.get(budget).is_some_and(|q| q.in_reserve(now));
        if low && priority == Priority::Background {
            return Err(format!("{SKIPPED}: the remaining quota is reserved."));
        }
        Ok(None)
    }

    pub(super) async fn acquire(&self, priority: Priority) -> Permit<'_> {
        // The semaphores are never closed, so acquiring can't fail.
        let background = match priority {
            Priority::Background => self.background.acquire().await.ok(),
            Priority::Interactive => None,
        };
        Permit {
            _background: background,
            _all: self.all.acquire().await.ok(),
        }
    }

    pub(super) fn record(&self, budget: &Budget, headers: &HeaderMap, now: u64) {
        let quota = (
            header_number(headers, "x-ratelimit-limit"),
            header_number(headers, "x-ratelimit-remaining"),
            header_number(headers, "x-ratelimit-reset"),
        );
        let (Some(limit), Some(remaining), Some(reset)) = quota else {
            return;
        };
        let mut budget = budget.clone();
        if let Some(resource) = headers
            .get("x-ratelimit-resource")
            .and_then(|v| v.to_str().ok())
        {
            budget.resource = resource.to_string();
        }
        {
            let mut state = self.lock();
            // Answers arrive out of order: within one window the balance only goes down.
            let known = state.quotas.get(&budget).filter(|q| q.reset == reset);
            let remaining = known.map_or(remaining, |q| q.remaining.min(remaining));
            state.quotas.insert(
                budget,
                Quota {
                    limit,
                    remaining,
                    reset,
                },
            );
        }
        self.announce(now);
    }

    pub(super) fn pause(&self, host: &str, secs: u64, now: u64) {
        {
            let mut state = self.lock();
            let until = state.paused.entry(host.to_string()).or_insert(0);
            *until = (*until).max(now + secs);
        }
        self.announce(now);
    }

    fn snapshot(state: &State, now: u64) -> Snapshot {
        let paused = state.paused.values().filter(|until| **until > now).max();
        let low = state
            .quotas
            .values()
            .filter(|q| q.in_reserve(now))
            .map(|q| q.reset)
            .max();
        Snapshot {
            paused_until: paused.map(|secs| secs * 1000),
            low_until: low.map(|secs| secs * 1000),
        }
    }

    /// Tells the frontend when the paused or low state changes.
    fn announce(&self, now: u64) {
        let changed = {
            let mut state = self.lock();
            let snapshot = Self::snapshot(&state, now);
            (snapshot != state.announced).then(|| {
                state.announced = snapshot.clone();
                snapshot
            })
        };
        if let Some(snapshot) = changed {
            events::emit(events::RATE_LIMIT, serde_json::json!(snapshot));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn budget(host: &str) -> Budget {
        Budget {
            host: host.into(),
            account: "a".into(),
            resource: "core".into(),
        }
    }

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        pairs
            .iter()
            .filter_map(|(k, v)| Some((k.parse().ok()?, v.parse().ok()?)))
            .collect::<HeaderMap>()
    }

    fn quota(remaining: &str) -> HeaderMap {
        headers(&[
            ("x-ratelimit-limit", "5000"),
            ("x-ratelimit-remaining", remaining),
            ("x-ratelimit-reset", "2000"),
        ])
    }

    #[test]
    fn background_stops_at_the_reserve_and_interactive_does_not() {
        let gate = Gate::new();
        let b = budget("reserve");
        gate.record(&b, &quota("501"), 1000);
        assert_eq!(gate.admit(&b, Priority::Background, 1000), Ok(None));
        gate.record(&b, &quota("500"), 1000);
        assert!(gate.admit(&b, Priority::Background, 1000).is_err());
        assert_eq!(gate.admit(&b, Priority::Interactive, 1000), Ok(None));
        // A late answer from before the balance dropped doesn't lift the reserve.
        gate.record(&b, &quota("501"), 1000);
        assert!(gate.admit(&b, Priority::Background, 1000).is_err());
        // The quota window has reset.
        assert_eq!(gate.admit(&b, Priority::Background, 2000), Ok(None));
    }

    #[test]
    fn a_pause_covers_the_host_until_it_ends() {
        let gate = Gate::new();
        gate.pause("h", 120, 1000);
        let other_resource = Budget {
            resource: "graphql".into(),
            ..budget("h")
        };
        assert!(gate
            .admit(&other_resource, Priority::Background, 1119)
            .is_err());
        let message = gate.admit(&budget("h"), Priority::Interactive, 1000);
        assert_eq!(message, Err(limit_message(120)));
        assert_eq!(
            gate.admit(&budget("h"), Priority::Interactive, 1115),
            Ok(Some(Duration::from_secs(5)))
        );
        assert_eq!(
            gate.admit(&budget("h"), Priority::Background, 1120),
            Ok(None)
        );
        assert_eq!(
            gate.admit(&budget("other"), Priority::Background, 1000),
            Ok(None)
        );
    }

    #[test]
    fn pause_length_comes_from_the_headers() {
        assert_eq!(
            pause_secs(&headers(&[("retry-after", "30")]), false, 0),
            Some(30)
        );
        assert_eq!(pause_secs(&quota("0"), false, 1900), Some(100));
        assert_eq!(pause_secs(&headers(&[]), true, 0), Some(DEFAULT_PAUSE_SECS));
        assert_eq!(pause_secs(&quota("4000"), false, 0), None);
    }

    #[test]
    fn concurrency_is_capped_with_room_left_for_the_user() {
        tauri::async_runtime::block_on(async {
            let gate = Gate::new();
            let mut held = Vec::new();
            for _ in 0..MAX_CONCURRENT_BACKGROUND {
                held.push(gate.acquire(Priority::Background).await);
            }
            assert_eq!(gate.background.available_permits(), 0);
            for _ in 0..(MAX_CONCURRENT - MAX_CONCURRENT_BACKGROUND) {
                held.push(gate.acquire(Priority::Interactive).await);
            }
            assert_eq!(gate.all.available_permits(), 0);
            drop(held);
            assert_eq!(gate.all.available_permits(), MAX_CONCURRENT);
        });
    }

    #[test]
    fn priority_defaults_to_interactive() {
        tauri::async_runtime::block_on(async {
            assert_eq!(current_priority(), Priority::Interactive);
            let inside = with_priority(Some(true), async { current_priority() }).await;
            assert_eq!(inside, Priority::Background);
            let inside = with_priority(None, async { current_priority() }).await;
            assert_eq!(inside, Priority::Interactive);
        });
    }
}
