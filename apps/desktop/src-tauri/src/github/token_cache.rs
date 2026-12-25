//! In-memory cache of the account tokens held in the OS keychain, so the keychain is read at most
//! once per account per app session instead of on every GitHub request.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// How long a failed keychain read (entry missing, or the user denied the access prompt) is
/// remembered, so polling doesn't re-open a denied prompt every few seconds.
const FAILED_READ_TTL: Duration = Duration::from_secs(60);

/// A token. Deliberately implements neither `Debug` nor `Display`, so it can't end up in a log.
#[derive(Clone)]
pub struct Secret(Arc<str>);

impl Secret {
    pub fn new(value: &str) -> Self {
        Secret(Arc::from(value))
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

#[derive(Default)]
enum Slot {
    #[default]
    Empty,
    Ready(Secret),
    /// GitHub answered 401 for this token: unusable until the account signs in again.
    Rejected(Secret),
    Failed(Instant, String),
}

#[derive(Default)]
pub struct TokenCache {
    slots: Mutex<HashMap<String, Arc<Mutex<Slot>>>>,
}

fn rejected_message(login: &str) -> String {
    format!("GitHub sign-in for {login} is no longer valid (GitHub rejected its token), please sign in again.")
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl TokenCache {
    pub fn global() -> &'static TokenCache {
        static CACHE: OnceLock<TokenCache> = OnceLock::new();
        CACHE.get_or_init(TokenCache::default)
    }

    fn slot(&self, login: &str) -> Arc<Mutex<Slot>> {
        lock(&self.slots)
            .entry(login.to_string())
            .or_default()
            .clone()
    }

    /// The token for `login`, calling `load` only when nothing is cached yet. The slot stays
    /// locked while `load` runs, so concurrent first reads lead to exactly one keychain read.
    pub fn get_with(
        &self,
        login: &str,
        load: impl FnOnce() -> Result<String, String>,
    ) -> Result<Secret, String> {
        let slot = self.slot(login);
        let mut slot = lock(&slot);
        match &*slot {
            Slot::Ready(secret) => return Ok(secret.clone()),
            Slot::Rejected(_) => return Err(rejected_message(login)),
            Slot::Failed(at, error) if at.elapsed() < FAILED_READ_TTL => return Err(error.clone()),
            Slot::Failed(..) | Slot::Empty => {}
        }
        match load() {
            Ok(token) => {
                let secret = Secret::new(&token);
                *slot = Slot::Ready(secret.clone());
                Ok(secret)
            }
            Err(error) => {
                *slot = Slot::Failed(Instant::now(), error.clone());
                Err(error)
            }
        }
    }

    /// The cached token, without ever touching the keychain. `None` means "not read yet".
    pub fn peek(&self, login: &str) -> Option<Result<Secret, String>> {
        let slot = self.slot(login);
        // A held lock means a keychain read is in flight: report "not cached" without waiting.
        let slot = slot.try_lock().ok()?;
        match &*slot {
            Slot::Ready(secret) => Some(Ok(secret.clone())),
            Slot::Rejected(_) => Some(Err(rejected_message(login))),
            Slot::Failed(..) | Slot::Empty => None,
        }
    }

    /// Stores a freshly issued token (sign-in).
    pub fn put(&self, login: &str, token: &str) {
        *lock(&self.slot(login)) = Slot::Ready(Secret::new(token));
    }

    /// Forgets everything about `login` (sign-out, account removal).
    pub fn forget(&self, login: &str) {
        lock(&self.slots).remove(login);
    }

    /// Forgets every account (the configured host changed, so old verdicts no longer apply).
    pub fn clear(&self) {
        lock(&self.slots).clear();
    }

    fn entries(&self) -> Vec<(String, Arc<Mutex<Slot>>)> {
        lock(&self.slots)
            .iter()
            .map(|(login, slot)| (login.clone(), slot.clone()))
            .collect()
    }

    /// Which account a token belongs to.
    pub fn login_for(&self, token: &str) -> Option<String> {
        self.entries().into_iter().find_map(|(login, slot)| {
            let slot = slot.try_lock().ok()?;
            match &*slot {
                Slot::Ready(secret) | Slot::Rejected(secret) if secret.expose() == token => {
                    Some(login)
                }
                _ => None,
            }
        })
    }

    /// GitHub answered 401 for `token`. Drops it from use and returns the affected logins that
    /// were not already marked, so the sign-in-again state is announced only once.
    pub fn reject(&self, token: &str) -> Vec<String> {
        self.entries()
            .into_iter()
            .filter_map(|(login, slot)| {
                let mut slot = slot.try_lock().ok()?;
                if !matches!(&*slot, Slot::Ready(secret) if secret.expose() == token) {
                    return None;
                }
                *slot = Slot::Rejected(Secret::new(token));
                Some(login)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn reads_once_and_serves_from_memory() {
        let cache = TokenCache::default();
        let reads = AtomicUsize::new(0);
        for _ in 0..5 {
            let secret = cache.get_with("a", || {
                reads.fetch_add(1, Ordering::SeqCst);
                Ok("t1".to_string())
            });
            assert_eq!(
                secret.ok().map(|s| s.expose().to_string()),
                Some("t1".into())
            );
        }
        assert_eq!(reads.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn concurrent_first_reads_trigger_one_keychain_read() {
        let cache = Arc::new(TokenCache::default());
        let reads = Arc::new(AtomicUsize::new(0));
        let threads: Vec<_> = (0..8)
            .map(|_| {
                let (cache, reads) = (cache.clone(), reads.clone());
                std::thread::spawn(move || {
                    cache.get_with("a", || {
                        reads.fetch_add(1, Ordering::SeqCst);
                        std::thread::sleep(Duration::from_millis(50));
                        Ok("t1".to_string())
                    })
                })
            })
            .collect();
        for thread in threads {
            assert!(thread.join().is_ok_and(|r| r.is_ok()));
        }
        assert_eq!(reads.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn rejected_token_is_not_reread_until_signed_in_again() {
        let cache = TokenCache::default();
        cache.put("a", "t1");
        assert_eq!(cache.reject("t1"), vec!["a".to_string()]);
        assert!(cache.reject("t1").is_empty());
        let res = cache.get_with("a", || panic!("must not read the keychain"));
        assert!(res.is_err_and(|e| e.contains("please sign in again")));
        cache.put("a", "t2");
        let res = cache.get_with("a", || panic!("must not read the keychain"));
        assert_eq!(res.ok().map(|s| s.expose().to_string()), Some("t2".into()));
    }

    #[test]
    fn forget_and_clear_cause_a_fresh_read() {
        let cache = TokenCache::default();
        cache.put("a", "t1");
        cache.forget("a");
        assert!(cache.peek("a").is_none());
        cache.put("a", "t1");
        cache.clear();
        let res = cache.get_with("a", || Ok("t2".into()));
        assert_eq!(res.ok().map(|s| s.expose().to_string()), Some("t2".into()));
    }

    #[test]
    fn failed_read_is_remembered_briefly() {
        let cache = TokenCache::default();
        assert!(cache.get_with("a", || Err("denied".into())).is_err());
        let res = cache.get_with("a", || panic!("must not prompt again"));
        assert!(res.is_err_and(|e| e == "denied"));
    }
}
