//! Which GitHub Actions workflows should report checks on a pull request. Read from the PR's own
//! commits where they are available locally, so a workflow added or removed by the PR counts even
//! when another branch is checked out.

use git2::{Oid, Repository};
use std::collections::BTreeMap;
use yaml_rust2::{Yaml, YamlLoader};

const DIR: &str = ".github/workflows";
/// `types` values of a `pull_request` trigger that fire while a PR is simply open.
const OPEN_PR_TYPES: &[&str] = &["opened", "synchronize", "reopened"];

fn is_workflow_file(name: &str) -> bool {
    name.ends_with(".yml") || name.ends_with(".yaml")
}

/// Adds the workflow files of `sha`'s tree to `files`, replacing same-named ones. `false` when the
/// commit isn't in the local repository.
fn read_commit(repo: &Repository, sha: &str, files: &mut BTreeMap<String, String>) -> bool {
    let Ok(tree) = Oid::from_str(sha)
        .and_then(|oid| repo.find_commit(oid))
        .and_then(|commit| commit.tree())
    else {
        return false;
    };
    let Ok(dir) = tree
        .get_path(std::path::Path::new(DIR))
        .and_then(|entry| entry.to_object(repo))
    else {
        return true;
    };
    for entry in dir.as_tree().into_iter().flat_map(|t| t.iter()) {
        let Some(name) = entry.name().filter(|n| is_workflow_file(n)) else {
            continue;
        };
        if let Some(blob) = entry.to_object(repo).ok().and_then(|o| o.into_blob().ok()) {
            files.insert(
                name.to_string(),
                String::from_utf8_lossy(blob.content()).into_owned(),
            );
        }
    }
    true
}

fn read_worktree(repo: &Repository, files: &mut BTreeMap<String, String>) {
    let Some(entries) = repo
        .workdir()
        .and_then(|dir| std::fs::read_dir(dir.join(DIR)).ok())
    else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_workflow_file(&name) {
            continue;
        }
        if let Ok(contents) = std::fs::read_to_string(entry.path()) {
            files.insert(name, contents);
        }
    }
}

/// GitHub's branch filter globs: `*` stops at "/", `**` does not.
fn glob_matches(pattern: &[u8], name: &[u8]) -> bool {
    match pattern {
        [] => name.is_empty(),
        [b'*', b'*', rest @ ..] => (0..=name.len()).any(|i| glob_matches(rest, &name[i..])),
        [b'*', rest @ ..] => (0..=name.len())
            .take_while(|&i| i == 0 || name[i - 1] != b'/')
            .any(|i| glob_matches(rest, &name[i..])),
        [first, rest @ ..] => name
            .split_first()
            .is_some_and(|(c, tail)| c == first && glob_matches(rest, tail)),
    }
}

fn strings(value: &Yaml) -> Vec<&str> {
    value.as_str().map(|s| vec![s]).unwrap_or_else(|| {
        value
            .as_vec()
            .map(|items| items.iter().filter_map(Yaml::as_str).collect())
            .unwrap_or_default()
    })
}

fn field<'a>(config: &'a Yaml, key: &str) -> Option<&'a Yaml> {
    config.as_hash()?.get(&Yaml::String(key.to_string()))
}

/// Whether `branch` passes the trigger's `branches` / `branches-ignore` filters. Later patterns
/// win, and a leading "!" excludes.
fn branch_allowed(config: &Yaml, branch: &str) -> bool {
    let matches = |pattern: &str| glob_matches(pattern.as_bytes(), branch.as_bytes());
    if let Some(patterns) = field(config, "branches") {
        return strings(patterns)
            .into_iter()
            .fold(false, |allowed, pattern| match pattern.strip_prefix('!') {
                Some(negated) => allowed && !matches(negated),
                None => allowed || matches(pattern),
            });
    }
    !field(config, "branches-ignore")
        .is_some_and(|patterns| strings(patterns).into_iter().any(matches))
}

fn pull_request_runs(config: &Yaml, base_ref: &str) -> bool {
    let opens = field(config, "types").is_none_or(|types| {
        strings(types)
            .iter()
            .any(|kind| OPEN_PR_TYPES.contains(kind))
    });
    opens && branch_allowed(config, base_ref)
}

fn push_runs(config: &Yaml, head_ref: &str) -> bool {
    let has = |key| field(config, key).is_some();
    let tags_only =
        (has("tags") || has("tags-ignore")) && !has("branches") && !has("branches-ignore");
    !tags_only && branch_allowed(config, head_ref)
}

/// Whether this workflow would run for a PR from `head_ref` into `base_ref`. Path filters are not
/// evaluated, and an unreadable file counts as not running.
fn runs_for_pr(contents: &str, head_ref: &str, base_ref: &str) -> bool {
    let Some(doc) = YamlLoader::load_from_str(contents)
        .ok()
        .and_then(|docs| docs.into_iter().next())
    else {
        return false;
    };
    let Some(on) = field(&doc, "on") else {
        return false;
    };
    let event_runs = |event: &str, config: &Yaml| match event {
        "pull_request" | "pull_request_target" => pull_request_runs(config, base_ref),
        "push" => push_runs(config, head_ref),
        _ => false,
    };
    match on.as_hash() {
        Some(events) => events.iter().any(|(event, config)| {
            event
                .as_str()
                .is_some_and(|event| event_runs(event, config))
        }),
        None => strings(on)
            .into_iter()
            .any(|event| event_runs(event, &Yaml::Null)),
    }
}

/// File names of the workflows expected to report checks on this PR. The base commit's files are
/// read first and the head's over them; without the head commit (a fork that was never fetched)
/// the checked-out files stand in for it.
pub fn expected_for_pr(
    repo_path: &str,
    head_sha: &str,
    base_sha: &str,
    head_ref: &str,
    base_ref: &str,
) -> Result<Vec<String>, String> {
    let repo = Repository::open(repo_path).map_err(|e| e.message().to_string())?;
    let mut files = BTreeMap::new();
    read_commit(&repo, base_sha, &mut files);
    if !read_commit(&repo, head_sha, &mut files) {
        read_worktree(&repo, &mut files);
    }
    Ok(files
        .into_iter()
        .filter(|(_, contents)| runs_for_pr(contents, head_ref, base_ref))
        .map(|(name, _)| name)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runs(yaml: &str) -> bool {
        runs_for_pr(yaml, "feature/x", "main")
    }

    #[test]
    fn reads_every_shape_of_the_on_key() {
        assert!(runs("on: push"));
        assert!(runs("on: [workflow_dispatch, pull_request]"));
        assert!(runs("on:\n  pull_request:\n"));
        assert!(runs("\"on\":\n  - push\n"));
        assert!(!runs("on: workflow_dispatch"));
        assert!(!runs("on:\n  schedule:\n    - cron: '0 0 * * *'\n"));
        assert!(!runs("jobs: {}"));
        assert!(!runs(": not yaml ["));
    }

    #[test]
    fn applies_branch_tag_and_type_filters() {
        assert!(!runs("on:\n  push:\n    branches: [main]\n"));
        assert!(runs("on:\n  push:\n    branches: ['feature/**']\n"));
        assert!(!runs("on:\n  push:\n    tags: ['v*']\n"));
        assert!(runs("on:\n  pull_request:\n    branches: [main]\n"));
        assert!(!runs("on:\n  pull_request:\n    branches: [release]\n"));
        assert!(!runs("on:\n  pull_request:\n    branches-ignore: [main]\n"));
        assert!(!runs("on:\n  pull_request:\n    types: [closed]\n"));
    }

    #[test]
    fn glob_stars_stop_at_slashes_unless_doubled() {
        assert!(glob_matches(b"release/*", b"release/1"));
        assert!(!glob_matches(b"release/*", b"release/1/2"));
        assert!(glob_matches(b"release/**", b"release/1/2"));
    }

    #[test]
    fn reads_workflows_from_the_pr_commit_not_the_checkout() {
        let dir = std::env::temp_dir().join(format!("gitbud-workflows-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let repo = Repository::init(&dir).unwrap();
        std::fs::create_dir_all(dir.join(DIR)).unwrap();
        std::fs::write(dir.join(DIR).join("tests.yaml"), "on: pull_request").unwrap();

        let mut index = repo.index().unwrap();
        index
            .add_path(std::path::Path::new(".github/workflows/tests.yaml"))
            .unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("t", "t@example.com").unwrap();
        let head = repo
            .commit(Some("HEAD"), &sig, &sig, "ci", &tree, &[])
            .unwrap()
            .to_string();
        std::fs::remove_dir_all(dir.join(".github")).unwrap();
        let path = dir.to_string_lossy().to_string();
        let unknown = "1".repeat(40);

        assert_eq!(
            expected_for_pr(&path, &head, &unknown, "feature/x", "main").unwrap(),
            vec!["tests.yaml".to_string()]
        );
        assert!(
            expected_for_pr(&path, &unknown, &unknown, "feature/x", "main")
                .unwrap()
                .is_empty()
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
