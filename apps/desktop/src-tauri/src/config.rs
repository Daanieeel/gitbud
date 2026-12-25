use git2::Repository;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoEntry {
    pub path: String,
    pub name: String,
    pub group: String,
    #[serde(default)]
    pub last_fetched: Option<i64>,
    /// User-assigned sidebar sections (e.g. "Work", "Personal") this repo is pinned to, for
    /// quick access. Additive — a repo can belong to any number of sections at once, and stays
    /// visible under its auto-derived `group` regardless.
    #[serde(default)]
    pub sections: Vec<String>,
    /// Per-repo override of which git identity (a GitHub account or SSH identity, opaque id
    /// interpreted by the frontend) authenticates git operations here. `None` means "use the
    /// global default identity".
    #[serde(default)]
    pub identity_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct RepoConfig {
    repos: Vec<RepoEntry>,
}

/// Held across every read-modify-write of `repos.json`. Commands run on separate blocking threads,
/// and `sync_repos` can fire at any moment (a repo changing on disk), so without this it could
/// write a stale list back over a reorder or a new section.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn write_lock() -> MutexGuard<'static, ()> {
    WRITE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn config_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or("could not resolve config directory")?;
    let dir = base.join("gitbud");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn repos_file() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("repos.json"))
}

/// Migrates the old single, overriding `section: Option<String>` field (from before repos
/// could be pinned to more than one section) into the new `sections: Vec<String>` field, so
/// upgrading doesn't silently drop anyone's existing pin.
fn migrate_legacy_section(mut value: serde_json::Value) -> serde_json::Value {
    if let Some(repos) = value.get_mut("repos").and_then(|r| r.as_array_mut()) {
        for repo in repos {
            let Some(obj) = repo.as_object_mut() else {
                continue;
            };
            let has_sections = obj.get("sections").is_some_and(|s| s.is_array());
            if has_sections {
                continue;
            }
            if let Some(section) = obj
                .remove("section")
                .and_then(|s| s.as_str().map(str::to_string))
            {
                obj.insert("sections".to_string(), serde_json::json!([section]));
            }
        }
    }
    value
}

pub fn load_repos() -> Result<Vec<RepoEntry>, String> {
    let file = repos_file()?;
    if !file.exists() {
        return Ok(Vec::new());
    }
    let contents = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let value: serde_json::Value = serde_json::from_str(&contents).map_err(|e| e.to_string())?;
    let config: RepoConfig =
        serde_json::from_value(migrate_legacy_section(value)).map_err(|e| e.to_string())?;
    Ok(config.repos)
}

fn save_repos(repos: &[RepoEntry]) -> Result<(), String> {
    let file = repos_file()?;
    let config = RepoConfig {
        repos: repos.to_vec(),
    };
    let contents = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    // Written aside and renamed so a concurrent reader never sees half a file.
    let temp = file.with_extension("json.tmp");
    fs::write(&temp, contents).map_err(|e| e.to_string())?;
    fs::rename(&temp, &file).map_err(|e| e.to_string())
}

/// Strips a leading "user@" and trailing ":port" from a host token, e.g.
/// "git@example.com:2222" -> "example.com".
fn clean_host(raw: &str) -> String {
    let after_at = raw.rsplit('@').next().unwrap_or(raw);
    after_at.split(':').next().unwrap_or(after_at).to_string()
}

/// Normalizes a configured GitHub host (e.g. from `github::auth::get_host`, which may carry a
/// port such as a GHES instance on "ghes.example.com:8443") the same way `remote_host` normalizes
/// a remote's host, so the two are comparable.
pub fn normalize_host(raw: &str) -> String {
    clean_host(raw)
}

/// Whether a repo's origin `remote_host` actually points at the configured GitHub host —
/// exact match, or GitHub's `ssh.github.com` (SSH over port 443, used when port 22 is blocked)
/// as an alias for "github.com".
pub fn is_github_remote_host(remote_host: &str, configured_github_host: &str) -> bool {
    let configured = normalize_host(configured_github_host);
    if remote_host.eq_ignore_ascii_case(&configured) {
        return true;
    }
    configured.eq_ignore_ascii_case("github.com")
        && remote_host.eq_ignore_ascii_case("ssh.github.com")
}

/// Parses a git remote URL into (host, owner, repo), handling both
/// "git@host:owner/repo.git" and "https://host/owner/repo.git" forms.
fn parse_remote(url: &str) -> Option<(String, String, String)> {
    let trimmed = url.trim_end_matches(".git").trim_end_matches('/');
    let (host_raw, path_part) = if let Some(idx) = trimmed.find("://") {
        let after_scheme = &trimmed[idx + 3..];
        let mut parts = after_scheme.splitn(2, '/');
        (parts.next()?, parts.next()?)
    } else {
        let idx = trimmed.find(':')?;
        (&trimmed[..idx], &trimmed[idx + 1..])
    };
    let host = clean_host(host_raw);

    let mut segments = path_part.rsplitn(2, '/');
    let repo_name = segments.next()?.to_string();
    let owner = segments.next()?.to_string();
    if host.is_empty() || owner.is_empty() || repo_name.is_empty() {
        return None;
    }
    Some((host, owner, repo_name))
}

/// Parses "owner/repo" out of an `origin`-style remote URL.
fn parse_owner_repo(url: &str) -> Option<(String, String)> {
    parse_remote(url).map(|(_, owner, repo)| (owner, repo))
}

/// Parses "owner/repo" out of a repo's `origin` remote URL.
pub fn remote_owner_repo(repo_path: &str) -> Option<(String, String)> {
    let repo = Repository::open(repo_path).ok()?;
    let url = repo.find_remote("origin").ok()?.url()?.to_string();
    parse_owner_repo(&url)
}

/// The host of a repo's `origin` remote, e.g. "github.com", "dev.azure.com", or a GitHub
/// Enterprise Server hostname. Used to check whether a remote actually points at GitHub before
/// treating its owner/repo as GitHub-addressable - `remote_owner_repo`'s parse is structural and
/// succeeds for any forge (Azure DevOps, GitLab, etc), not just GitHub.
pub fn remote_host(repo_path: &str) -> Option<String> {
    let repo = Repository::open(repo_path).ok()?;
    let url = repo.find_remote("origin").ok()?.url()?.to_string();
    parse_remote(&url).map(|(host, _, _)| host)
}

/// The host and best-effort web URL for a repo's `origin` remote, regardless of forge —
/// works for any host that serves its web UI at the same `host/owner/repo` path as its git
/// remote (GitHub, GitLab, Bitbucket, self-hosted Gitea/Forgejo, etc).
pub fn remote_web_info(repo_path: &str) -> Option<(String, String)> {
    let repo = Repository::open(repo_path).ok()?;
    let url = repo.find_remote("origin").ok()?.url()?.to_string();
    let (host, owner, repo_name) = parse_remote(&url)?;
    let web_url = format!("https://{host}/{owner}/{repo_name}");
    Some((host, web_url))
}

/// Derives an owner/group key from a remote URL, e.g. "git@github.com:owner/repo.git" -> "owner".
/// Falls back to "Local" when there's no remote to key off of.
fn group_from_remote(repo_path: &str) -> String {
    remote_owner_repo(repo_path)
        .map(|(owner, _)| owner)
        .unwrap_or_else(|| "Local".to_string())
}

/// Re-reads what each entry derives from its repository, so the sidebar follows the `origin`
/// remote however it was changed (publish, a terminal, another tool). Path, name, order, sections
/// and identity are left alone, and a repo that can't be opened right now keeps what it had.
/// `only` limits the work to one path. Returns whether anything changed.
fn refresh_entries(repos: &mut [RepoEntry], only: Option<&str>) -> bool {
    let mut changed = false;
    for entry in repos
        .iter_mut()
        .filter(|r| only.is_none_or(|path| r.path == path))
    {
        if Repository::open(&entry.path).is_err() {
            continue;
        }
        let group = group_from_remote(&entry.path);
        if entry.group != group {
            entry.group = group;
            changed = true;
        }
    }
    changed
}

/// `load_repos` plus `refresh_entries`, saving only when something moved. The flag says whether
/// it did.
pub fn sync_repos(only: Option<&str>) -> Result<(Vec<RepoEntry>, bool), String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    let changed = refresh_entries(&mut repos, only);
    if changed {
        save_repos(&repos)?;
    }
    Ok((repos, changed))
}

pub fn add_repo(path: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let canonical = std::fs::canonicalize(path)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .to_string();

    let mut repos = load_repos()?;
    if repos.iter().any(|r| r.path == canonical) {
        return Ok(repos);
    }

    Repository::open(&canonical).map_err(|e| e.message().to_string())?;
    let name = std::path::Path::new(&canonical)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| canonical.clone());
    let group = group_from_remote(&canonical);

    repos.push(RepoEntry {
        path: canonical,
        name,
        group,
        last_fetched: None,
        sections: Vec::new(),
        identity_id: None,
    });
    save_repos(&repos)?;
    Ok(repos)
}

pub fn remove_repo(path: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    repos.retain(|r| r.path != path);
    save_repos(&repos)?;
    Ok(repos)
}

pub fn add_repo_section(path: &str, section: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let section = section.trim();
    let mut repos = load_repos()?;
    if let Some(entry) = repos.iter_mut().find(|r| r.path == path) {
        if !section.is_empty() && !entry.sections.iter().any(|s| s == section) {
            entry.sections.push(section.to_string());
        }
    }
    save_repos(&repos)?;
    Ok(repos)
}

pub fn remove_repo_section(path: &str, section: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    if let Some(entry) = repos.iter_mut().find(|r| r.path == path) {
        entry.sections.retain(|s| s != section);
    }
    save_repos(&repos)?;
    Ok(repos)
}

/// Unpins every repo from `section` — the section itself has no identity beyond the repos
/// that reference it, so "removing" it just means no repo references it any more.
pub fn remove_section(section: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    for entry in repos.iter_mut() {
        entry.sections.retain(|s| s != section);
    }
    save_repos(&repos)?;
    Ok(repos)
}

pub fn rename_section(old: &str, new: &str) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let new = new.trim();
    if new.is_empty() || new == old {
        return load_repos();
    }
    let mut repos = load_repos()?;
    for entry in repos.iter_mut() {
        if entry.sections.iter().any(|s| s == old) {
            entry.sections.retain(|s| s != old);
            if !entry.sections.iter().any(|s| s == new) {
                entry.sections.push(new.to_string());
            }
        }
    }
    save_repos(&repos)?;
    Ok(repos)
}

pub fn set_repo_identity(
    path: &str,
    identity_id: Option<String>,
) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    if let Some(entry) = repos.iter_mut().find(|r| r.path == path) {
        entry.identity_id = identity_id.filter(|s| !s.trim().is_empty());
    }
    save_repos(&repos)?;
    Ok(repos)
}

/// Reorders the repo list to match `order` (a list of paths), for manual drag-to-reorder in
/// the sidebar. Repos not mentioned in `order` (shouldn't normally happen) keep their
/// relative order and are appended at the end.
pub fn set_repo_order(order: &[String]) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let repos = load_repos()?;
    let mut by_path: HashMap<String, RepoEntry> =
        repos.into_iter().map(|r| (r.path.clone(), r)).collect();

    let mut reordered = Vec::with_capacity(by_path.len());
    for path in order {
        if let Some(entry) = by_path.remove(path) {
            reordered.push(entry);
        }
    }
    reordered.extend(by_path.into_values());

    save_repos(&reordered)?;
    Ok(reordered)
}

pub fn touch_last_fetched(path: &str, timestamp: i64) -> Result<Vec<RepoEntry>, String> {
    let _guard = write_lock();
    let mut repos = load_repos()?;
    if let Some(entry) = repos.iter_mut().find(|r| r.path == path) {
        entry.last_fetched = Some(timestamp);
    }
    save_repos(&repos)?;
    Ok(repos)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_remote_ssh_form_captures_host() {
        assert_eq!(
            parse_remote("git@github.com:owner/repo.git"),
            Some((
                "github.com".to_string(),
                "owner".to_string(),
                "repo".to_string()
            ))
        );
    }

    #[test]
    fn parse_remote_https_form_captures_host() {
        assert_eq!(
            parse_remote("https://gitlab.com/owner/repo.git"),
            Some((
                "gitlab.com".to_string(),
                "owner".to_string(),
                "repo".to_string()
            ))
        );
    }

    #[test]
    fn parse_remote_ssh_scheme_with_port_strips_user_and_port() {
        assert_eq!(
            parse_remote("ssh://git@example.com:2222/owner/repo.git"),
            Some((
                "example.com".to_string(),
                "owner".to_string(),
                "repo".to_string()
            ))
        );
    }

    #[test]
    fn parse_owner_repo_ssh_form() {
        assert_eq!(
            parse_owner_repo("git@github.com:owner/repo.git"),
            Some(("owner".to_string(), "repo".to_string()))
        );
    }

    #[test]
    fn parse_owner_repo_https_form() {
        assert_eq!(
            parse_owner_repo("https://github.com/owner/repo.git"),
            Some(("owner".to_string(), "repo".to_string()))
        );
    }

    #[test]
    fn parse_owner_repo_https_no_dot_git_suffix() {
        assert_eq!(
            parse_owner_repo("https://github.com/owner/repo"),
            Some(("owner".to_string(), "repo".to_string()))
        );
    }

    #[test]
    fn parse_owner_repo_trailing_slash() {
        assert_eq!(
            parse_owner_repo("https://github.com/owner/repo/"),
            Some(("owner".to_string(), "repo".to_string()))
        );
    }

    #[test]
    fn parse_owner_repo_enterprise_host() {
        assert_eq!(
            parse_owner_repo("https://git.company.com/owner/repo.git"),
            Some(("owner".to_string(), "repo".to_string()))
        );
    }

    #[test]
    fn parse_remote_azure_devops_is_structurally_owner_repo_shaped() {
        // Azure DevOps URLs parse "successfully" here even though they aren't GitHub —
        // callers that need to know a remote is actually GitHub must check the host
        // themselves (see `remote_host` and `github_remote_owner_repo`).
        assert_eq!(
            parse_remote("https://dev.azure.com/org/project/_git/repo"),
            Some((
                "dev.azure.com".to_string(),
                "org/project/_git".to_string(),
                "repo".to_string()
            ))
        );
    }

    #[test]
    fn remote_host_strips_ssh_user_and_port() {
        assert_eq!(
            clean_host("git@ssh.dev.azure.com:22"),
            "ssh.dev.azure.com".to_string()
        );
    }

    #[test]
    fn is_github_remote_host_matches_exact_host() {
        assert!(is_github_remote_host("github.com", "github.com"));
        assert!(is_github_remote_host(
            "ghes.company.com",
            "ghes.company.com"
        ));
    }

    #[test]
    fn is_github_remote_host_normalizes_configured_host_port() {
        // A GHES host configured with a port (e.g. "ghes.company.com:8443") must still match
        // the remote host, which `remote_host` already normalizes by stripping the port.
        assert!(is_github_remote_host(
            "ghes.company.com",
            "ghes.company.com:8443"
        ));
    }

    #[test]
    fn is_github_remote_host_allows_ssh_github_com_alias() {
        // ssh.github.com is GitHub's SSH-over-443 endpoint for github.com.
        assert!(is_github_remote_host("ssh.github.com", "github.com"));
    }

    #[test]
    fn is_github_remote_host_does_not_alias_ssh_github_com_for_ghes() {
        // The ssh.github.com alias is specific to github.com — a GHES instance never gets it.
        assert!(!is_github_remote_host("ssh.github.com", "ghes.company.com"));
    }

    #[test]
    fn is_github_remote_host_rejects_other_forges() {
        assert!(!is_github_remote_host("dev.azure.com", "github.com"));
        assert!(!is_github_remote_host(
            "ect.dmz.collab.tunme.de",
            "github.com"
        ));
    }

    #[test]
    fn parse_owner_repo_rejects_host_only_url() {
        assert_eq!(parse_owner_repo("https://github.com/"), None);
        assert_eq!(parse_owner_repo("https://github.com"), None);
    }

    #[test]
    fn parse_owner_repo_rejects_garbage() {
        assert_eq!(parse_owner_repo(""), None);
        assert_eq!(parse_owner_repo("not-a-url"), None);
    }

    fn entry(path: &str, group: &str) -> RepoEntry {
        RepoEntry {
            path: path.to_string(),
            name: "repo".to_string(),
            group: group.to_string(),
            last_fetched: Some(1),
            sections: vec!["Work".to_string()],
            identity_id: Some("ssh:1".to_string()),
        }
    }

    #[test]
    fn refresh_entries_follows_the_origin_remote() {
        let dir = std::env::temp_dir().join(format!("gitbud-refresh-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let repo = Repository::init(&dir).unwrap();
        let path = dir.to_string_lossy().to_string();
        let mut repos = vec![entry(&path, "Local")];

        assert!(!refresh_entries(&mut repos, None));

        repo.remote("origin", "git@github.com:acme/repo.git")
            .unwrap();
        assert!(!refresh_entries(&mut repos, Some("/some/other/repo")));
        assert!(refresh_entries(&mut repos, Some(&path)));
        assert_eq!(repos[0].group, "acme");
        assert_eq!(repos[0].sections, vec!["Work".to_string()]);
        assert_eq!(repos[0].identity_id.as_deref(), Some("ssh:1"));

        repo.remote_delete("origin").unwrap();
        assert!(refresh_entries(&mut repos, None));
        assert_eq!(repos[0].group, "Local");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn refresh_entries_keeps_the_group_of_a_missing_repo() {
        let mut repos = vec![entry("/definitely/not/here", "acme")];
        assert!(!refresh_entries(&mut repos, None));
        assert_eq!(repos[0].group, "acme");
    }

    #[test]
    fn migrate_legacy_section_converts_singular_to_plural() {
        let input = serde_json::json!({
            "repos": [{"path": "/a", "name": "a", "group": "g", "section": "Work"}]
        });
        let migrated = migrate_legacy_section(input);
        let sections = migrated["repos"][0]["sections"].as_array().unwrap();
        assert_eq!(sections, &vec![serde_json::json!("Work")]);
    }

    #[test]
    fn migrate_legacy_section_leaves_existing_sections_alone() {
        let input = serde_json::json!({
            "repos": [{"path": "/a", "name": "a", "group": "g", "sections": ["Personal"]}]
        });
        let migrated = migrate_legacy_section(input.clone());
        assert_eq!(migrated, input);
    }

    #[test]
    fn migrate_legacy_section_handles_missing_section_field() {
        let input = serde_json::json!({
            "repos": [{"path": "/a", "name": "a", "group": "g"}]
        });
        let migrated = migrate_legacy_section(input.clone());
        assert_eq!(migrated, input);
    }
}
