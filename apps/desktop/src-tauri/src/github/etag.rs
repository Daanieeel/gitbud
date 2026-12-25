//! Conditional requests. Every GET response that carries an `ETag` is kept (in `pr_cache.sqlite`,
//! so it survives a restart); the next GET for the same URL sends `If-None-Match`, and GitHub's
//! 304 answer, which doesn't count against the rate limit, is served from the stored body.
//!
//! Entries are keyed by account and full URL (which includes the host), so two accounts never
//! share a private body. Tokens are never stored.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, OnceLock};

use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH, CONTENT_TYPE, ETAG, IF_NONE_MATCH, LINK,
};
use reqwest::StatusCode;
use rusqlite::{params, Connection, OptionalExtension};

pub(crate) const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS etag_cache (
        account TEXT NOT NULL, url TEXT NOT NULL, etag TEXT NOT NULL,
        content_type TEXT, link TEXT, body BLOB NOT NULL, used INTEGER NOT NULL,
        PRIMARY KEY (account, url)
    );
";

#[derive(Debug, Clone, Copy)]
struct Limits {
    entries: i64,
    total_bytes: i64,
    body_bytes: usize,
}

const LIMITS: Limits = Limits {
    entries: 1000,
    total_bytes: 20 * 1024 * 1024,
    body_bytes: 2 * 1024 * 1024,
};

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Entry {
    etag: String,
    content_type: Option<String>,
    link: Option<String>,
    body: Vec<u8>,
}

pub(super) struct EtagStore {
    conn: Mutex<Connection>,
    limits: Limits,
}

impl EtagStore {
    fn init(conn: Connection, limits: Limits) -> rusqlite::Result<Self> {
        conn.execute_batch("PRAGMA busy_timeout=5000;")?;
        conn.execute_batch(SCHEMA)?;
        Ok(EtagStore {
            conn: Mutex::new(conn),
            limits,
        })
    }

    fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode=WAL;")?;
        Self::init(conn, LIMITS)
    }

    /// The process-wide store; `None` when the database can't be opened, in which case requests
    /// are simply sent unconditionally.
    fn global() -> Option<&'static EtagStore> {
        static STORE: OnceLock<Option<EtagStore>> = OnceLock::new();
        STORE.get_or_init(Self::open_global).as_ref()
    }

    #[cfg(not(test))]
    fn open_global() -> Option<EtagStore> {
        let dir = crate::pr_cache::dir_path().ok()?;
        Self::open(&Path::new(&dir).join("pr_cache.sqlite")).ok()
    }

    /// Tests never touch the user's real database.
    #[cfg(test)]
    fn open_global() -> Option<EtagStore> {
        Self::init(Connection::open_in_memory().ok()?, LIMITS).ok()
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn get(&self, account: &str, url: &str) -> Option<Entry> {
        let conn = self.lock();
        let entry = conn
            .query_row(
                "SELECT etag, content_type, link, body FROM etag_cache WHERE account = ?1 AND url = ?2",
                params![account, url],
                |row| {
                    Ok(Entry {
                        etag: row.get(0)?,
                        content_type: row.get(1)?,
                        link: row.get(2)?,
                        body: row.get(3)?,
                    })
                },
            )
            .optional()
            .ok()
            .flatten()?;
        let _ = conn.execute(
            "UPDATE etag_cache SET used = (SELECT MAX(used) + 1 FROM etag_cache) WHERE account = ?1 AND url = ?2",
            params![account, url],
        );
        Some(entry)
    }

    fn put(&self, account: &str, url: &str, entry: &Entry) -> rusqlite::Result<()> {
        if entry.body.len() > self.limits.body_bytes {
            return Ok(());
        }
        let conn = self.lock();
        conn.execute(
            "INSERT OR REPLACE INTO etag_cache (account, url, etag, content_type, link, body, used)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(used), 0) + 1 FROM etag_cache))",
            params![
                account,
                url,
                entry.etag,
                entry.content_type,
                entry.link,
                entry.body
            ],
        )?;
        // Least recently used entries go first, until both bounds hold.
        loop {
            let (count, bytes): (i64, i64) = conn.query_row(
                "SELECT COUNT(*), COALESCE(SUM(LENGTH(body)), 0) FROM etag_cache",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            if count <= self.limits.entries && bytes <= self.limits.total_bytes {
                return Ok(());
            }
            conn.execute(
                "DELETE FROM etag_cache WHERE rowid IN (SELECT rowid FROM etag_cache ORDER BY used LIMIT 1)",
                [],
            )?;
        }
    }

    fn forget(&self, account: &str) {
        let _ = self.lock().execute(
            "DELETE FROM etag_cache WHERE account = ?1",
            params![account],
        );
    }
}

/// Drops everything stored for a removed account.
pub(super) fn forget_account(account: &str) {
    if let Some(store) = EtagStore::global() {
        store.forget(account);
    }
}

/// The revalidation state of one GET request.
pub(super) struct Conditional {
    account: String,
    url: String,
    cached: Option<Entry>,
}

impl Conditional {
    /// Looks up `request` for `account` and adds `If-None-Match` when a body is stored.
    pub(super) async fn prepare(account: String, request: &mut reqwest::Request) -> Conditional {
        let url = request.url().to_string();
        let (key_account, key_url) = (account.clone(), url.clone());
        let cached = tauri::async_runtime::spawn_blocking(move || {
            EtagStore::global()?.get(&key_account, &key_url)
        })
        .await
        .unwrap_or(None);
        if let Some(value) = cached
            .as_ref()
            .and_then(|e| HeaderValue::from_str(&e.etag).ok())
        {
            request.headers_mut().insert(IF_NONE_MATCH, value);
        }
        Conditional {
            account,
            url,
            cached,
        }
    }

    /// Turns a 304 back into the stored 200, and stores a fresh 200 that has an `ETag`.
    pub(super) async fn apply(self, res: reqwest::Response) -> Result<reqwest::Response, String> {
        let status = res.status();
        if status == StatusCode::NOT_MODIFIED {
            let Some(entry) = self.cached else {
                return Ok(res);
            };
            // Keeps the 304's own headers (rate limit counters, a newer `Link`).
            let mut headers = res.headers().clone();
            let restored = [(CONTENT_TYPE, entry.content_type), (LINK, entry.link)];
            for (name, value) in restored {
                let value = value.and_then(|v| HeaderValue::from_str(&v).ok());
                if let (false, Some(value)) = (headers.contains_key(&name), value) {
                    headers.insert(name, value);
                }
            }
            return Ok(rebuild(StatusCode::OK, headers, entry.body));
        }
        let header = |name: HeaderName| {
            res.headers()
                .get(name)
                .and_then(|v: &HeaderValue| v.to_str().ok())
                .map(str::to_string)
        };
        let (Some(etag), content_type) = (header(ETAG), header(CONTENT_TYPE)) else {
            return Ok(res);
        };
        let is_json = content_type.as_deref().is_some_and(|c| c.contains("json"));
        if status != StatusCode::OK || !is_json {
            return Ok(res);
        }
        let link = header(LINK);
        let headers = res.headers().clone();
        let body = res.bytes().await.map_err(|e| e.to_string())?.to_vec();
        let entry = Entry {
            etag,
            content_type,
            link,
            body: body.clone(),
        };
        let stored = tauri::async_runtime::spawn_blocking(move || {
            if let Some(store) = EtagStore::global() {
                if let Err(e) = store.put(&self.account, &self.url, &entry) {
                    eprintln!("etag cache write failed: {e}");
                }
            }
        })
        .await;
        if let Err(e) = stored {
            eprintln!("etag cache write task failed: {e}");
        }
        Ok(rebuild(status, headers, body))
    }
}

fn rebuild(status: StatusCode, mut headers: HeaderMap, body: Vec<u8>) -> reqwest::Response {
    headers.remove(CONTENT_LENGTH);
    let mut response = http::Response::new(body);
    *response.status_mut() = status;
    *response.headers_mut() = headers;
    reqwest::Response::from(response)
}

#[cfg(test)]
mod tests {
    use super::super::client::{send_checked, GhClient};
    use super::super::mock::{Mock, Reply};
    use super::super::token_cache::TokenCache;
    use super::*;

    fn entry(body: &str) -> Entry {
        Entry {
            etag: "\"e\"".into(),
            content_type: None,
            link: None,
            body: body.as_bytes().to_vec(),
        }
    }

    fn store(limits: Limits) -> EtagStore {
        EtagStore::init(Connection::open_in_memory().expect("memory db"), limits).expect("schema")
    }

    #[test]
    fn accounts_do_not_share_bodies_and_removal_drops_only_one() {
        let store = store(LIMITS);
        store
            .put("a", "https://h/x", &entry("secret-a"))
            .expect("put");
        assert!(store.get("b", "https://h/x").is_none());
        store
            .put("b", "https://h/x", &entry("secret-b"))
            .expect("put");
        store.forget("a");
        assert!(store.get("a", "https://h/x").is_none());
        assert_eq!(store.get("b", "https://h/x"), Some(entry("secret-b")));
    }

    #[test]
    fn evicts_least_recently_used_by_count_and_size() {
        let store = store(Limits {
            entries: 2,
            total_bytes: 10,
            body_bytes: 8,
        });
        store.put("a", "1", &entry("aaaa")).expect("put");
        store.put("a", "2", &entry("bbbb")).expect("put");
        assert!(store.get("a", "1").is_some());
        store.put("a", "3", &entry("cccc")).expect("put");
        assert!(store.get("a", "2").is_none());
        assert!(store.get("a", "1").is_some());
        store.put("a", "4", &entry("dddddddd")).expect("put");
        assert!(store.get("a", "1").is_none());
        assert!(store.get("a", "4").is_some());
        store
            .put("a", "5", &entry("too large to keep"))
            .expect("put");
        assert!(store.get("a", "5").is_none());
    }

    #[test]
    fn survives_reopening_the_database() {
        let path = std::env::temp_dir().join(format!("gitbud-etag-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        EtagStore::open(&path)
            .and_then(|s| s.put("a", "u", &entry("kept")))
            .expect("write");
        let read = EtagStore::open(&path).expect("reopen").get("a", "u");
        let _ = std::fs::remove_file(&path);
        assert_eq!(read, Some(entry("kept")));
    }

    #[test]
    fn a_304_returns_the_stored_body_and_a_200_replaces_it() {
        tauri::async_runtime::block_on(async {
            let mock = Mock::start(|request, index| {
                let sent = request.headers.get("if-none-match").cloned();
                match index {
                    0 => Reply::json(200, r#"{"v":1}"#).header("etag", "\"one\""),
                    1 if sent.as_deref() == Some("\"one\"") => Reply::json(304, ""),
                    _ => Reply::json(200, r#"{"v":2}"#).header("etag", "\"two\""),
                }
            })
            .await;
            TokenCache::global().put("etag-user", "etag-token");
            let gh = GhClient::with_base(&mock.url, "etag-token");
            let mut bodies = Vec::new();
            for _ in 0..3 {
                let res = send_checked(gh.get("/x")).await.expect("request");
                assert_eq!(res.status(), 200);
                bodies.push(res.text().await.expect("body"));
            }
            assert_eq!(bodies, [r#"{"v":1}"#, r#"{"v":1}"#, r#"{"v":2}"#]);
            assert_eq!(mock.requests()[2].headers["if-none-match"], "\"one\"");
        });
    }
}
