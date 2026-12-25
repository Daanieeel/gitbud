//! The root `.gitignore`: reading and writing it byte for byte, what each rule matches, and
//! asking git why a path is ignored.

use crate::git_cli;
use crate::text_codec::{self, Encoding};
use crate::wildmatch::{fold, Pattern};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

const FILE_NAME: &str = ".gitignore";
/// Paths listed per rule. The count is always complete.
const SAMPLE_PATHS: usize = 200;
/// Working tree entries looked at before giving up, so a huge repository stays responsive.
const MAX_ENTRIES: usize = 200_000;

/// Error text the frontend recognises to reload the file.
pub const CHANGED_ON_DISK: &str = ".gitignore changed on disk";

#[derive(Debug, Clone, Serialize)]
pub struct GitignoreFile {
    pub exists: bool,
    pub text: String,
    pub encoding: Encoding,
}

pub fn read(repo_path: &str) -> Result<GitignoreFile, String> {
    let bytes = match std::fs::read(Path::new(repo_path).join(FILE_NAME)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(GitignoreFile {
                exists: false,
                text: String::new(),
                encoding: Encoding::Utf8,
            })
        }
        Err(e) => return Err(e.to_string()),
    };
    let (text, encoding) = text_codec::decode(&bytes).ok_or(".gitignore is a binary file")?;
    Ok(GitignoreFile {
        exists: true,
        text,
        encoding,
    })
}

/// Writes `content` if the file still reads as `expected` (`None`: still does not exist).
pub fn write(
    repo_path: &str,
    content: &str,
    encoding: Encoding,
    expected: Option<&str>,
) -> Result<(), String> {
    let current = read(repo_path)?;
    if current.exists.then_some(current.text.as_str()) != expected {
        return Err(CHANGED_ON_DISK.to_string());
    }
    let bytes = text_codec::encode(content, encoding)?;
    std::fs::write(Path::new(repo_path).join(FILE_NAME), bytes).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct RuleMatches {
    /// Zero based line number in the file.
    pub line: usize,
    pub count: usize,
    pub paths: Vec<String>,
    /// Tracked files this rule would ignore if they were not tracked.
    pub tracked: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Analysis {
    pub rules: Vec<RuleMatches>,
    /// The working tree was too large to walk completely.
    pub truncated: bool,
}

struct Matcher {
    ignore_case: bool,
    /// Each rule with its line number.
    patterns: Vec<(usize, Pattern)>,
}

impl Matcher {
    /// The rules matching a path, by index.
    fn hits(&self, path: &str, is_dir: bool) -> Vec<usize> {
        let parts: Vec<Vec<char>> = path
            .split('/')
            .map(|part| fold(part, self.ignore_case))
            .collect();
        (0..self.patterns.len())
            .filter(|&i| self.patterns[i].1.matches(&parts, is_dir))
            .collect()
    }

    /// The last matching rule decides. `Some` if it ignores the path.
    fn excluding(&self, hits: &[usize]) -> Option<usize> {
        hits.last()
            .copied()
            .filter(|&i| !self.patterns[i].1.negated)
    }
}

/// Records what each rule matches. An ignored directory is listed and not entered, which is what
/// git does and what keeps `node_modules` cheap.
fn walk(root: &Path, matcher: &Matcher, rules: &mut [RuleMatches]) -> bool {
    let mut seen = 0;
    let mut pending = vec![String::new()];
    while let Some(dir) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(root.join(&dir)) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == ".git" {
                continue;
            }
            seen += 1;
            if seen > MAX_ENTRIES {
                return true;
            }
            let is_dir = entry.file_type().is_ok_and(|kind| kind.is_dir());
            let path = format!("{dir}{name}");
            let hits = matcher.hits(&path, is_dir);
            let shown = if is_dir {
                format!("{path}/")
            } else {
                path.clone()
            };
            for &i in &hits {
                rules[i].count += 1;
                if rules[i].paths.len() < SAMPLE_PATHS {
                    rules[i].paths.push(shown.clone());
                }
            }
            // A nested repository is its own world.
            let enter = is_dir
                && matcher.excluding(&hits).is_none()
                && !root.join(&path).join(".git").exists();
            if enter {
                pending.push(shown);
            }
        }
    }
    false
}

/// Attributes each tracked file that the rules would ignore to the rule responsible.
fn find_tracked(
    repo: &git2::Repository,
    matcher: &Matcher,
    rules: &mut [RuleMatches],
) -> Result<(), String> {
    let index = repo.index().map_err(|e| e.message().to_string())?;
    let mut directories: HashMap<String, Option<usize>> = HashMap::new();
    let mut previous = String::new();
    for entry in index.iter() {
        let path = String::from_utf8_lossy(&entry.path).into_owned();
        // A conflicted path has one entry per stage.
        if path == previous {
            continue;
        }
        let by_directory = path.match_indices('/').find_map(|(end, _)| {
            let dir = &path[..end];
            if let Some(&known) = directories.get(dir) {
                return known;
            }
            let found = matcher.excluding(&matcher.hits(dir, true));
            directories.insert(dir.to_string(), found);
            found
        });
        let rule = by_directory.or_else(|| matcher.excluding(&matcher.hits(&path, false)));
        if let Some(i) = rule {
            rules[i].tracked.push(path.clone());
        }
        previous = path;
    }
    Ok(())
}

pub fn analyze(repo_path: &str, content: &str) -> Result<Analysis, String> {
    let repo = git2::Repository::open(repo_path).map_err(|e| e.message().to_string())?;
    let ignore_case = repo
        .config()
        .and_then(|config| config.get_bool("core.ignorecase"))
        .unwrap_or(false);
    let patterns: Vec<(usize, Pattern)> = content
        .split('\n')
        .enumerate()
        .filter_map(|(line, text)| Pattern::parse(text, ignore_case).map(|p| (line, p)))
        .collect();
    let mut rules: Vec<RuleMatches> = patterns
        .iter()
        .map(|&(line, _)| RuleMatches {
            line,
            ..RuleMatches::default()
        })
        .collect();
    let matcher = Matcher {
        ignore_case,
        patterns,
    };

    let truncated = walk(Path::new(repo_path), &matcher, &mut rules);
    find_tracked(&repo, &matcher, &mut rules)?;
    Ok(Analysis { rules, truncated })
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct IgnoreCheck {
    pub ignored: bool,
    /// The file holding the deciding rule: nested, root, `info/exclude` or the global excludes.
    pub source: Option<String>,
    pub line: Option<usize>,
    pub pattern: Option<String>,
    pub tracked: bool,
}

pub fn check(repo_path: &str, path: &str) -> Result<IgnoreCheck, String> {
    let input = format!("{path}\0");
    let out = git_cli::output(
        repo_path,
        &[
            "check-ignore",
            "--no-index",
            "--verbose",
            "--non-matching",
            "-z",
            "--stdin",
        ],
        Some(input.as_bytes()),
    )?;
    // 1 only means "not ignored".
    if !matches!(out.status.code(), Some(0 | 1)) {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let mut fields = out
        .stdout
        .split(|&b| b == 0)
        .map(|f| String::from_utf8_lossy(f).into_owned());
    let mut next = || fields.next().filter(|f| !f.is_empty());
    let source = next();
    let line = next().and_then(|n| n.parse().ok());
    let pattern = next();

    let tracked = git_cli::output(
        repo_path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--error-unmatch",
            "--",
            path,
        ],
        None,
    )?
    .status
    .success();
    Ok(IgnoreCheck {
        ignored: pattern.as_ref().is_some_and(|p| !p.starts_with('!')),
        source,
        line,
        pattern,
        tracked,
    })
}

/// `git rm --cached`: stops tracking the files and leaves them on disk.
pub fn untrack(repo_path: &str, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let input: Vec<u8> = paths
        .iter()
        .flat_map(|path| [path.as_bytes(), b"\0"].concat())
        .collect();
    git_cli::run(
        repo_path,
        &[
            "--literal-pathspecs",
            "rm",
            "--cached",
            "-r",
            "--quiet",
            "--pathspec-from-file=-",
            "--pathspec-file-nul",
        ],
        Some(&input),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git_cli::test_support::TempRepo;

    #[test]
    fn writes_only_over_what_was_read() {
        let repo = TempRepo::new("ignore-write");
        let root = repo.root();
        assert!(!read(&root).unwrap().exists);
        write(&root, "a\r\nb", Encoding::Utf8, None).unwrap();
        assert_eq!(repo.read(".gitignore"), b"a\r\nb");
        assert_eq!(
            write(&root, "c", Encoding::Utf8, None),
            Err(CHANGED_ON_DISK.to_string())
        );
        write(&root, "c\n", Encoding::Utf8, Some("a\r\nb")).unwrap();
        assert_eq!(read(&root).unwrap().text, "c\n");
    }

    #[test]
    fn reports_matches_and_tracked_files_per_rule() {
        let repo = TempRepo::new("ignore-analyze");
        repo.write("kept.log", "x");
        repo.write("vendor/lib.js", "x");
        repo.commit_all("tracked before the rules");
        repo.write("a.log", "x");
        repo.write("sub/b.log", "x");
        repo.write("node_modules/dep/c.log", "x");
        let content = "*.log\r\n# deps\r\nnode_modules/\r\nvendor/\r\nnothing\r\n!sub/b.log\r\n";

        let analysis = analyze(&repo.root(), content).unwrap();
        let rule = |line: usize| analysis.rules.iter().find(|r| r.line == line).unwrap();
        assert_eq!(rule(0).count, 3);
        assert_eq!(rule(0).tracked, vec!["kept.log"]);
        assert_eq!(rule(2).paths, vec!["node_modules/"]);
        assert_eq!(rule(3).tracked, vec!["vendor/lib.js"]);
        assert_eq!(rule(4).count, 0);
        assert_eq!(rule(5).paths, vec!["sub/b.log"]);
        assert!(!analysis.truncated);
    }

    #[test]
    fn agrees_with_git_about_what_is_ignored() {
        let repo = TempRepo::new("ignore-agree");
        let content = "*.o\n!keep.o\n/out\ndocs/**/*.pdf\ntmp/\n[Bb]in\n";
        repo.write(".gitignore", content);
        let paths = [
            "a.o",
            "keep.o",
            "out/x",
            "src/out",
            "docs/a.pdf",
            "docs/x/y/b.pdf",
            "other/c.pdf",
            "tmp/y",
            "src/Bin",
            "readme",
        ];
        for path in paths {
            repo.write(path, "x");
        }
        let untracked = repo.git(&["ls-files", "--others", "--exclude-standard"]);

        let analysis = analyze(&repo.root(), content).unwrap();
        let matcher_paths: Vec<&String> = analysis.rules.iter().flat_map(|r| &r.paths).collect();
        for path in paths {
            let ignored = check(&repo.root(), path).unwrap().ignored;
            assert_eq!(ignored, !untracked.lines().any(|l| l == path), "{path}");
        }
        for listed in ["a.o", "out/", "docs/x/y/b.pdf", "tmp/", "src/Bin"] {
            assert!(matcher_paths.iter().any(|p| *p == listed), "{listed}");
        }
        assert!(!matcher_paths.iter().any(|p| *p == "other/c.pdf"));
    }

    #[test]
    fn check_names_the_deciding_rule_and_untrack_keeps_the_file() {
        let repo = TempRepo::new("ignore-check");
        repo.write("sub/a.log", "x");
        repo.commit_all("add");
        repo.write("sub/.gitignore", "\n*.log\n");

        let found = check(&repo.root(), "sub/a.log").unwrap();
        assert!(found.ignored && found.tracked);
        assert_eq!(found.source.as_deref(), Some("sub/.gitignore"));
        assert_eq!(found.line, Some(2));
        assert!(!check(&repo.root(), "other.txt").unwrap().ignored);

        untrack(&repo.root(), &["sub/a.log".to_string()]).unwrap();
        assert!(!check(&repo.root(), "sub/a.log").unwrap().tracked);
        assert!(repo.path.join("sub/a.log").exists());
    }
}
