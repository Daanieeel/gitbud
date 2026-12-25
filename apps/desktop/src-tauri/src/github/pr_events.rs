//! GitHub event streams: GitHub itself reports changes to the PR that is open, over one long-lived
//! Server-Sent Events connection, instead of the app asking again and again. The feature is a
//! preview that GitHub enables per account; wherever it is refused, polling does the job alone.
//! Comments are not among the events, so slow polling continues either way.
//! https://docs.github.com/integrations/how-tos/using-github-event-streams

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::header::ACCEPT;
use reqwest::StatusCode;
use serde::Deserialize;
use tauri::async_runtime::JoinHandle;
use tokio::sync::oneshot;

use super::auth::get_token_async;
use super::client::{send_with_retry, GhClient};
use super::events;
use super::quota::{self, now};

const EVENT_TYPES: [&str; 5] = [
    "com.github.pull_request.review.submitted.v1",
    "com.github.pull_request.head.changed.v1",
    "com.github.pull_request.state.changed.v1",
    "com.github.pull_request.merge_conflict.v1",
    "com.github.pull_request.check_suite.status.changed.v1",
];
/// Clicking through a list of PRs shouldn't subscribe to each of them.
const SETTLE: Duration = Duration::from_secs(2);
/// GitHub sends a keep-alive at least every 15 seconds while nothing happens.
const SILENCE_LIMIT: Duration = Duration::from_secs(45);
/// A connection that lasted this long worked, however it ended.
const HEALTHY_AFTER: Duration = Duration::from_secs(120);
/// Subscriptions end after 24 hours, so no connection outlives this.
const CONNECTION_LIMIT: Duration = Duration::from_secs(25 * 60 * 60);
/// The preview isn't enabled for the account, or it can't see the PR.
const REFUSED_PAUSE_SECS: u64 = 60 * 60;
/// The account has too many subscriptions; others end over time.
const LIMIT_PAUSE_SECS: u64 = 10 * 60;
const MAX_FAILURES: u32 = 6;
const MAX_BACKOFF: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub struct Target {
    pub repo_path: String,
    pub login: String,
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub number: u64,
}

impl Target {
    fn url(&self) -> String {
        let Target {
            host, owner, repo, ..
        } = self;
        format!("https://{host}/{owner}/{repo}/pull/{}", self.number)
    }

    async fn client(&self) -> Result<GhClient, String> {
        GhClient::new(&self.host, &get_token_async(&self.login).await?)
    }

    fn announce(&self) {
        events::emit(
            events::PR_CHANGED,
            serde_json::json!({ "repo_path": self.repo_path, "number": self.number }),
        );
    }
}

/// The running watch. Dropping `stop` ends it.
struct Watch {
    _stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

fn current() -> MutexGuard<'static, Option<Watch>> {
    static CURRENT: Mutex<Option<Watch>> = Mutex::new(None);
    CURRENT.lock().unwrap_or_else(|p| p.into_inner())
}

pub fn watch(target: Target) {
    // Subscriptions exist on github.com only.
    if target.host != "github.com" {
        unwatch();
        return;
    }
    let mut current = current();
    let previous = current.take().map(|w| w.task);
    let (stop, stopped) = oneshot::channel();
    let task = tauri::async_runtime::spawn(quota::with_priority(Some(true), async move {
        // GitHub answers with the same subscription for the same PR, so the previous watch must
        // have deleted its own before this one asks.
        if let Some(previous) = previous {
            let _ = previous.await;
        }
        run(&target, stopped).await;
    }));
    *current = Some(Watch { _stop: stop, task });
}

pub fn unwatch() {
    // The task stays in place without its `stop`, so the next watch can wait for its cleanup.
    let mut current = current();
    if let Some(Watch { task, .. }) = current.take() {
        let (stop, _) = oneshot::channel();
        *current = Some(Watch { _stop: stop, task });
    }
}

async fn run(target: &Target, mut stopped: oneshot::Receiver<()>) {
    loop {
        tokio::select! {
            _ = tokio::time::sleep(SETTLE) => {}
            _ = &mut stopped => return,
        }
        let Some(subscription) = open(target).await else {
            return;
        };
        let ending = tokio::select! {
            ending = follow(target, &subscription.events_url) => ending,
            _ = &mut stopped => Ending::Stop,
        };
        if let Ok(gh) = target.client().await {
            let path = format!("/event-subscriptions/{}", subscription.id());
            let _ = send_with_retry(gh.delete(&path)).await;
        }
        if ending != Ending::Renew {
            return;
        }
    }
}

#[derive(Debug, Deserialize)]
struct Subscription {
    id: serde_json::Value,
    events_url: String,
}

impl Subscription {
    fn id(&self) -> String {
        match self.id.as_str() {
            Some(id) => id.to_string(),
            None => self.id.to_string(),
        }
    }
}

/// Accounts and PRs GitHub refused, and until when not to ask again (Unix seconds).
fn refused() -> MutexGuard<'static, HashMap<String, u64>> {
    static REFUSED: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    REFUSED
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|p| p.into_inner())
}

async fn open(target: &Target) -> Option<Subscription> {
    let account = format!("{}\n{}", target.host, target.login);
    let pr = format!("{account}\n{}", target.url());
    let asked_before = |key: &String| refused().get(key).is_some_and(|until| *until > now());
    if asked_before(&account) || asked_before(&pr) {
        return None;
    }
    let gh = target.client().await.ok()?;
    match subscribe(&gh, &target.url()).await {
        Ok(subscription) => Some(subscription),
        Err(status) => {
            let pauses = [
                (StatusCode::FORBIDDEN, account.clone(), REFUSED_PAUSE_SECS),
                (StatusCode::UNPROCESSABLE_ENTITY, account, LIMIT_PAUSE_SECS),
                (StatusCode::NOT_FOUND, pr, REFUSED_PAUSE_SECS),
            ];
            let pause = pauses.into_iter().find(|(s, ..)| Some(*s) == status);
            if let Some((_, key, secs)) = pause {
                refused().insert(key, now() + secs);
            }
            None
        }
    }
}

/// `Err` carries the status GitHub refused with, if it answered at all.
async fn subscribe(gh: &GhClient, pr_url: &str) -> Result<Subscription, Option<StatusCode>> {
    let body = serde_json::json!({ "resource_url": pr_url, "event_types": EVENT_TYPES });
    let res = send_with_retry(gh.post("/event-subscriptions").json(&body))
        .await
        .map_err(|_| None)?;
    if !res.status().is_success() {
        return Err(Some(res.status()));
    }
    let subscription: Subscription = res.json().await.map_err(|_| None)?;
    // The stream request carries the token, so it must stay on GitHub's API.
    let on_api = subscription
        .events_url
        .strip_prefix(gh.base())
        .is_some_and(|rest| rest.starts_with('/'));
    on_api.then_some(subscription).ok_or(None)
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Ending {
    Reconnect,
    /// The subscription is over: make a new one.
    Renew,
    Stop,
}

fn backoff(failures: u32) -> Duration {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    let jitter = f64::from(nanos) / 1e9;
    Duration::from_secs(1 << failures.min(6))
        .min(MAX_BACKOFF)
        .mul_f64(0.5 + jitter / 2.0)
}

/// Reads the subscription's events, reconnecting as needed, until it ends.
async fn follow(target: &Target, events_url: &str) -> Ending {
    let mut failures = 0;
    let mut first = true;
    loop {
        // Fresh for every connection: the last one may have outlived its token.
        let Ok(gh) = target.client().await else {
            return Ending::Stop;
        };
        let opened = Instant::now();
        let mut changes = 0;
        // What happened between two connections is unknown, so opening a later one counts too.
        let ending = connection(&gh, events_url, |change| {
            changes += u32::from(change == Change::Event);
            if change == Change::Event || !first {
                target.announce();
            }
        })
        .await;
        first = false;
        if ending != Ending::Reconnect {
            return ending;
        }
        let worked = changes > 0 || opened.elapsed() >= HEALTHY_AFTER;
        failures = if worked { 0 } else { failures + 1 };
        if failures > MAX_FAILURES {
            return Ending::Stop;
        }
        tokio::time::sleep(backoff(failures)).await;
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Change {
    Opened,
    Event,
}

/// One connection. Not sent through the request gate: it would hold a slot for hours.
async fn connection(gh: &GhClient, events_url: &str, mut on: impl FnMut(Change)) -> Ending {
    let Ok(url) = reqwest::Url::parse(events_url) else {
        return Ending::Stop;
    };
    let request = gh
        .get_url(url)
        .header(ACCEPT, "text/event-stream")
        .timeout(CONNECTION_LIMIT);
    let Ok(mut res) = request.send().await else {
        return Ending::Reconnect;
    };
    if res.status().is_client_error() && res.status() != StatusCode::TOO_MANY_REQUESTS {
        return Ending::Stop;
    }
    if !res.status().is_success() {
        return Ending::Reconnect;
    }
    on(Change::Opened);
    let mut frames = Frames::default();
    while let Ok(Ok(Some(chunk))) = tokio::time::timeout(SILENCE_LIMIT, res.chunk()).await {
        for frame in frames.push(&chunk) {
            if frame.event == "github.stream.end" {
                return end_of(&frame.data);
            }
            on(Change::Event);
        }
    }
    Ending::Reconnect
}

fn end_of(data: &str) -> Ending {
    let end: serde_json::Value = serde_json::from_str(data).unwrap_or_default();
    if end["outcome"] == "subscription_ended" {
        Ending::Renew
    } else {
        Ending::Reconnect
    }
}

#[derive(Debug, Default, PartialEq)]
struct Frame {
    event: String,
    data: String,
}

/// Splits a Server-Sent Events body into frames. Comments (the keep-alives) yield nothing.
#[derive(Default)]
struct Frames {
    pending: Vec<u8>,
    frame: Frame,
}

impl Frames {
    fn push(&mut self, chunk: &[u8]) -> Vec<Frame> {
        self.pending.extend_from_slice(chunk);
        let mut done = Vec::new();
        while let Some(end) = self.pending.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.pending.drain(..=end).collect();
            let line = String::from_utf8_lossy(&line);
            let line = line.trim_end_matches(['\r', '\n']);
            if line.is_empty() {
                let frame = std::mem::take(&mut self.frame);
                if frame != Frame::default() {
                    done.push(frame);
                }
                continue;
            }
            let (field, value) = line.split_once(':').unwrap_or((line, ""));
            let value = value.strip_prefix(' ').unwrap_or(value);
            if field == "event" {
                self.frame.event = value.to_string();
            }
            if field == "data" {
                self.frame.data.push_str(value);
            }
        }
        done
    }
}

#[cfg(test)]
mod tests {
    use super::super::mock::{Mock, Reply};
    use super::*;

    #[test]
    fn frames_survive_any_chunking_and_skip_keep_alives() {
        let body = b": hi\n\nevent: a.v1\r\ndata: {\"x\":\r\ndata: 1}\r\n\r\n: hi\n\ndata: y\n\n";
        for size in [1, 7, body.len()] {
            let mut frames = Frames::default();
            let read: Vec<Frame> = body.chunks(size).flat_map(|c| frames.push(c)).collect();
            assert_eq!(
                read,
                [
                    Frame {
                        event: "a.v1".into(),
                        data: "{\"x\":1}".into()
                    },
                    Frame {
                        event: String::new(),
                        data: "y".into()
                    }
                ]
            );
        }
    }

    #[test]
    fn a_connection_reports_changes_and_how_it_ended() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|_, index| {
                let bodies = [
                    "event: com.github.pull_request.head.changed.v1\ndata: {}\n\nevent: github.stream.end\ndata: {\"outcome\":\"reconnect\"}\n\n",
                    "event: github.stream.end\ndata: {\"outcome\":\"subscription_ended\"}\n\n",
                    ": keep-alive\n\n",
                ];
                bodies.get(index).map_or_else(
                    || Reply::json(404, "{}"),
                    |body| Reply::json(200, body),
                )
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "stream-token");
            let url = format!("{}/event-subscriptions/1/events", mock.url);
            let mut endings = Vec::new();
            let mut changes = Vec::new();
            for _ in 0..4 {
                endings.push(connection(&gh, &url, |c| changes.push(c)).await);
            }
            assert_eq!(
                endings,
                [
                    Ending::Reconnect,
                    Ending::Renew,
                    Ending::Reconnect,
                    Ending::Stop
                ]
            );
            let events = changes.iter().filter(|c| **c == Change::Event).count();
            assert_eq!((events, changes.len()), (1, 4));
            assert_eq!(mock.requests()[0].headers["accept"], "text/event-stream");
        });
    }

    #[test]
    fn subscribing_reports_refusals_and_never_leaves_the_api() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|request, index| {
                let host = &request.headers["host"];
                let elsewhere = r#"{"id":1,"events_url":"https://example.com/events"}"#;
                let good = format!(r#"{{"id":7,"events_url":"http://{host}/events"}}"#);
                match index {
                    0 => Reply::json(201, &good),
                    1 => Reply::json(201, elsewhere),
                    _ => Reply::json(403, r#"{"message":"Event subscriptions are not enabled"}"#),
                }
            })
            .await;
            let gh = GhClient::with_base(&mock.url, "subscribe-token");
            let pr = "https://github.com/a/b/pull/1";
            let subscription = subscribe(&gh, pr).await.expect("subscription");
            assert_eq!(subscription.id(), "7");
            assert_eq!(subscribe(&gh, pr).await.unwrap_err(), None);
            assert_eq!(
                subscribe(&gh, pr).await.unwrap_err(),
                Some(StatusCode::FORBIDDEN)
            );
            assert!(mock.requests()[0].body.contains(pr));
        });
    }

    #[test]
    fn backoff_grows_to_a_limit() {
        assert!(backoff(0) <= Duration::from_secs(1));
        assert!(backoff(3) >= Duration::from_secs(4));
        assert!(backoff(40) <= MAX_BACKOFF);
    }
}
