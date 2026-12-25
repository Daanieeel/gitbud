//! `git blame` through git's porcelain output, which also says where each line was before the
//! commit that last touched it, and carries the line's text.

use crate::git_cli;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize)]
pub struct BlameCommit {
    pub author_name: String,
    pub author_email: String,
    pub summary: String,
    pub timestamp: i64,
}

/// The version of the file a line's commit changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BlameOrigin {
    pub oid: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BlameLine {
    pub line_no: usize,
    /// The line's number in the commit that introduced it.
    pub orig_line_no: usize,
    /// All zeros for a line that is not committed yet.
    pub oid: String,
    pub text: String,
    pub previous: Option<BlameOrigin>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Blame {
    pub binary: bool,
    pub commits: HashMap<String, BlameCommit>,
    pub lines: Vec<BlameLine>,
}

const UNCOMMITTED_OID: &str = "0000000000000000000000000000000000000000";

/// Undoes git's C style quoting of unusual paths.
fn unquote(path: &str) -> String {
    let Some(inner) = path.strip_prefix('"').and_then(|p| p.strip_suffix('"')) else {
        return path.to_string();
    };
    let mut out = String::new();
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        out.extend(chars.next().map(|escaped| match escaped {
            't' => '\t',
            'n' => '\n',
            other => other,
        }));
    }
    out
}

fn parse(porcelain: &[u8]) -> Blame {
    let mut blame = Blame::default();
    let mut header: Option<(String, usize, usize)> = None;
    let mut commit = BlameCommit::default();
    let mut previous = None;

    for raw in porcelain.split(|&b| b == b'\n') {
        // The line's text closes its entry and is the only part starting with a tab.
        if let Some(text) = raw.strip_prefix(b"\t") {
            let Some((oid, orig_line_no, line_no)) = header.take() else {
                continue;
            };
            blame.binary |= text.contains(&0);
            let text = text.strip_suffix(b"\r").unwrap_or(text);
            blame
                .commits
                .insert(oid.clone(), std::mem::take(&mut commit));
            blame.lines.push(BlameLine {
                line_no,
                orig_line_no,
                oid,
                text: String::from_utf8_lossy(text).into_owned(),
                previous: previous.take(),
            });
            continue;
        }
        let line = String::from_utf8_lossy(raw);
        if header.is_none() {
            let mut fields = line.split(' ');
            let oid = fields.next().unwrap_or_default();
            let orig = fields.next().and_then(|n| n.parse().ok());
            let last = fields.next().and_then(|n| n.parse().ok());
            if let (Some(orig), Some(last)) = (orig, last) {
                header = Some((oid.to_string(), orig, last));
            }
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line.as_ref(), ""));
        match key {
            "author" => commit.author_name = value.to_string(),
            "author-mail" => commit.author_email = value.trim_matches(['<', '>']).to_string(),
            "author-time" => commit.timestamp = value.parse().unwrap_or_default(),
            "summary" => commit.summary = value.to_string(),
            "previous" => {
                previous = value.split_once(' ').map(|(oid, path)| BlameOrigin {
                    oid: oid.to_string(),
                    path: unquote(path),
                });
            }
            _ => {}
        }
    }
    if blame.binary {
        blame.commits.clear();
        blame.lines.clear();
    }
    blame
}

/// A file git has no history for: everything in it is uncommitted.
fn uncommitted(bytes: &[u8]) -> Blame {
    if bytes.contains(&0) {
        return Blame {
            binary: true,
            ..Blame::default()
        };
    }
    let text = String::from_utf8_lossy(bytes);
    let lines: Vec<BlameLine> = text
        .lines()
        .enumerate()
        .map(|(index, line)| BlameLine {
            line_no: index + 1,
            orig_line_no: index + 1,
            oid: UNCOMMITTED_OID.to_string(),
            text: line.to_string(),
            previous: None,
        })
        .collect();
    let commits = lines
        .first()
        .map(|line| (line.oid.clone(), BlameCommit::default()))
        .into_iter()
        .collect();
    Blame {
        binary: false,
        commits,
        lines,
    }
}

/// Blames `path` as of `rev`, or the working tree file when there is no `rev`.
pub fn blame_file(repo_path: &str, path: &str, rev: Option<&str>) -> Result<Blame, String> {
    let mut args = vec!["-c", "core.quotePath=false", "blame", "--line-porcelain"];
    args.extend(rev);
    args.extend(["--", path]);

    let out = git_cli::output(repo_path, &args, None)?;
    if out.status.success() {
        return Ok(parse(&out.stdout));
    }
    let error = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let full = Path::new(repo_path).join(path);
    let in_head = git_cli::output(
        repo_path,
        &["cat-file", "-e", &format!("HEAD:{path}")],
        None,
    )?;
    if rev.is_none() && !in_head.status.success() && full.is_file() {
        return std::fs::read(full)
            .map(|bytes| uncommitted(&bytes))
            .map_err(|e| e.to_string());
    }
    Err(error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git_cli::test_support::TempRepo;

    #[test]
    fn attributes_lines_and_points_at_the_previous_version() {
        let repo = TempRepo::new("blame-basic");
        repo.write("a.txt", "line1\r\nline2\r\n");
        let first = repo.commit_all("add lines");
        repo.write("a.txt", "line1\r\nchanged\r\n");
        let second = repo.commit_all("change line2");

        let blame = blame_file(&repo.root(), "a.txt", None).unwrap();
        assert_eq!(blame.lines.len(), 2);
        assert_eq!(blame.lines[0].oid, first);
        assert_eq!(blame.lines[0].previous, None);
        assert_eq!(blame.lines[1].oid, second);
        assert_eq!(blame.lines[1].text, "changed");
        assert_eq!(
            blame.lines[1].previous,
            Some(BlameOrigin {
                oid: first.clone(),
                path: "a.txt".to_string()
            })
        );
        assert_eq!(blame.commits[&second].summary, "change line2");
        assert_eq!(blame.commits[&second].author_email, "test@example.com");

        let before = blame_file(&repo.root(), "a.txt", Some(&first)).unwrap();
        assert_eq!(before.lines[1].text, "line2");
    }

    #[test]
    fn follows_a_rename() {
        let repo = TempRepo::new("blame-rename");
        repo.write("old.txt", "one\ntwo\nthree\n");
        repo.commit_all("add");
        repo.git(&["mv", "old.txt", "new.txt"]);
        repo.write("new.txt", "one\nTWO\nthree\n");
        repo.commit_all("rename and edit");

        let blame = blame_file(&repo.root(), "new.txt", None).unwrap();
        assert_eq!(blame.lines[1].previous.as_ref().unwrap().path, "old.txt");
    }

    #[test]
    fn marks_uncommitted_lines_and_untracked_files() {
        let repo = TempRepo::new("blame-dirty");
        repo.write("a.txt", "one\n");
        repo.commit_all("add");
        repo.write("a.txt", "one\ntwo\n");
        repo.write("new.txt", "fresh\n");

        let edited = blame_file(&repo.root(), "a.txt", None).unwrap();
        assert_eq!(edited.lines[1].oid, UNCOMMITTED_OID);
        let untracked = blame_file(&repo.root(), "new.txt", None).unwrap();
        assert_eq!(untracked.lines[0].oid, UNCOMMITTED_OID);
        assert_eq!(untracked.lines[0].text, "fresh");
    }

    #[test]
    fn reports_binary_files_and_missing_paths() {
        let repo = TempRepo::new("blame-binary");
        repo.write("a.bin", b"a\0b\n");
        repo.commit_all("add");
        assert!(blame_file(&repo.root(), "a.bin", None).unwrap().binary);
        assert!(blame_file(&repo.root(), "missing", None).is_err());
    }

    #[test]
    fn unquotes_unusual_paths() {
        assert_eq!(unquote("plain.txt"), "plain.txt");
        assert_eq!(unquote("\"a\\\"b\\tc\""), "a\"b\tc");
    }
}
