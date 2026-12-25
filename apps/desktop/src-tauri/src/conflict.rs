//! Merge conflicts: the three index stages of a conflicted path, and writing its resolution.

use crate::git_cli;
use crate::text_codec::{self, Encoding};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Above this size a file is resolved by taking one side, not edited line by line.
const MAX_EDITABLE_BYTES: usize = 5 * 1024 * 1024;

/// One changed line range between the base and a side, in zero-based line numbers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub base_start: usize,
    pub base_len: usize,
    pub side_start: usize,
    pub side_len: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConflictDocument {
    pub base_exists: bool,
    pub ours_exists: bool,
    pub theirs_exists: bool,
    /// Binary, too large, a symlink or a submodule: only whole-side resolution is possible.
    pub binary: bool,
    pub base: String,
    pub ours: String,
    pub theirs: String,
    pub ours_changes: Vec<Change>,
    pub theirs_changes: Vec<Change>,
    pub encoding: Encoding,
    /// The file on disk, and its hash to detect edits made while the editor is open.
    pub working: Option<String>,
    pub working_hash: Option<String>,
    /// The file on disk no longer is what git wrote when the merge stopped.
    pub working_modified: bool,
}

struct Stage {
    mode: String,
    oid: String,
}

/// The entries of `path` in index stages 1 (base), 2 (ours) and 3 (theirs).
fn stages(repo_path: &str, path: &str) -> Result<[Option<Stage>; 3], String> {
    let listing = git_cli::run(
        repo_path,
        &["--literal-pathspecs", "ls-files", "-u", "-z", "--", path],
        None,
    )?;
    let mut found = [None, None, None];
    for record in listing.split(|&b| b == 0).filter(|r| !r.is_empty()) {
        let record = String::from_utf8_lossy(record);
        let Some((meta, _)) = record.split_once('\t') else {
            continue;
        };
        let mut fields = meta.split(' ');
        let (Some(mode), Some(oid), Some(stage)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let slot = stage.parse::<usize>().ok().and_then(|n| n.checked_sub(1));
        if let Some(slot) = slot.and_then(|n| found.get_mut(n)) {
            *slot = Some(Stage {
                mode: mode.to_string(),
                oid: oid.to_string(),
            });
        }
    }
    Ok(found)
}

/// A stage's content as checkout would write it (line ending conversion and filters applied).
fn stage_bytes(repo_path: &str, path: &str, stage: &Stage) -> Result<Vec<u8>, String> {
    let filter_path = format!("--path={path}");
    git_cli::run(
        repo_path,
        &["cat-file", "--filters", &filter_path, &stage.oid],
        None,
    )
}

fn changes(base: &str, side: &str) -> Result<Vec<Change>, String> {
    let mut options = git2::DiffOptions::new();
    options.context_lines(0).force_text(true);
    let patch = git2::Patch::from_buffers(
        base.as_bytes(),
        None,
        side.as_bytes(),
        None,
        Some(&mut options),
    )
    .map_err(|e| e.message().to_string())?;

    // A range of zero lines is reported as "after line N", a non-empty one as "from line N".
    let zero_based = |start: u32, len: u32| (start - u32::from(len > 0)) as usize;
    (0..patch.num_hunks())
        .map(|index| {
            let (hunk, _) = patch.hunk(index).map_err(|e| e.message().to_string())?;
            Ok(Change {
                base_start: zero_based(hunk.old_start(), hunk.old_lines()),
                base_len: hunk.old_lines() as usize,
                side_start: zero_based(hunk.new_start(), hunk.new_lines()),
                side_len: hunk.new_lines() as usize,
            })
        })
        .collect()
}

fn hash(bytes: &[u8]) -> Result<String, String> {
    git2::Oid::hash_object(git2::ObjectType::Blob, bytes)
        .map(|oid| oid.to_string())
        .map_err(|e| e.message().to_string())
}

fn read_optional(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Everything but the marker lines, whose labels differ between `git merge` and `merge-file`.
fn without_marker_labels(bytes: &[u8]) -> Vec<&[u8]> {
    const MARKERS: [&[u8]; 3] = [b"<<<<<<<", b"|||||||", b">>>>>>>"];
    bytes
        .split_inclusive(|&b| b == b'\n')
        .filter(|line| !MARKERS.iter().any(|marker| line.starts_with(marker)))
        .collect()
}

/// Redoes git's three way merge of the stages and compares it with the file on disk.
fn differs_from_git_merge(
    repo_path: &str,
    sides: &[Vec<u8>; 3],
    working: &[u8],
) -> Result<bool, String> {
    let dir: PathBuf = std::env::temp_dir().join(format!(
        "gitbud-merge-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let result = (|| -> Result<bool, String> {
        let [base, ours, theirs] = ["base", "ours", "theirs"].map(|name| dir.join(name));
        for (file, bytes) in [&base, &ours, &theirs].iter().zip(sides) {
            std::fs::write(file, bytes).map_err(|e| e.to_string())?;
        }
        let merged = git_cli::output(
            repo_path,
            &[
                "merge-file",
                "-p",
                &ours.to_string_lossy(),
                &base.to_string_lossy(),
                &theirs.to_string_lossy(),
            ],
            None,
        )?;
        Ok(without_marker_labels(&merged.stdout) != without_marker_labels(working))
    })();
    let _ = std::fs::remove_dir_all(&dir);
    result
}

pub fn load(repo_path: &str, path: &str) -> Result<ConflictDocument, String> {
    let stages = stages(repo_path, path)?;
    if stages.iter().all(Option::is_none) {
        return Err(format!("{path} is not conflicted"));
    }
    let regular = stages
        .iter()
        .flatten()
        .all(|stage| stage.mode.starts_with("100"));

    let mut bytes: [Vec<u8>; 3] = Default::default();
    if regular {
        for (slot, stage) in bytes.iter_mut().zip(&stages) {
            if let Some(stage) = stage {
                *slot = stage_bytes(repo_path, path, stage)?;
            }
        }
    }
    let working_bytes = if regular {
        read_optional(&Path::new(repo_path).join(path))?
    } else {
        None
    };

    let fits = bytes
        .iter()
        .chain(working_bytes.as_ref())
        .all(|b| b.len() <= MAX_EDITABLE_BYTES);
    let decoded: Option<Vec<(String, Encoding)>> = (regular && fits)
        .then(|| {
            bytes
                .iter()
                .map(|b| text_codec::decode(b))
                .collect::<Option<Vec<_>>>()
        })
        .flatten();

    let mut document = ConflictDocument {
        base_exists: stages[0].is_some(),
        ours_exists: stages[1].is_some(),
        theirs_exists: stages[2].is_some(),
        binary: decoded.is_none(),
        base: String::new(),
        ours: String::new(),
        theirs: String::new(),
        ours_changes: Vec::new(),
        theirs_changes: Vec::new(),
        encoding: Encoding::Utf8,
        working: None,
        working_hash: working_bytes.as_deref().map(hash).transpose()?,
        working_modified: false,
    };
    let Some(decoded) = decoded else {
        return Ok(document);
    };

    // The encoding of the file as it is on this branch wins, then theirs, then the ancestor's.
    let encoding_of = [1, 2, 0]
        .into_iter()
        .find(|&i| stages[i].is_some())
        .unwrap_or(1);
    document.encoding = decoded[encoding_of].1;
    document.base = decoded[0].0.clone();
    document.ours = decoded[1].0.clone();
    document.theirs = decoded[2].0.clone();
    document.ours_changes = changes(&document.base, &document.ours)?;
    document.theirs_changes = changes(&document.base, &document.theirs)?;

    if let Some(working) = &working_bytes {
        document.working = text_codec::decode(working).map(|(text, _)| text);
        if document.ours_exists && document.theirs_exists {
            document.working_modified = differs_from_git_merge(repo_path, &bytes, working)?;
        }
    }
    Ok(document)
}

/// Error text the frontend recognises to offer overwriting.
pub const CHANGED_ON_DISK: &str = "The file changed on disk since it was opened";

/// Writes the resolution. With `stage` the path is marked as resolved, without it the path
/// stays conflicted. `expected_hash` guards against overwriting edits made elsewhere.
pub fn save(
    repo_path: &str,
    path: &str,
    content: &str,
    encoding: Encoding,
    expected_hash: Option<&str>,
    stage: bool,
) -> Result<String, String> {
    let full = Path::new(repo_path).join(path);
    if let Some(expected) = expected_hash {
        let current = read_optional(&full)?.as_deref().map(hash).transpose()?;
        if current.is_some_and(|current| current != expected) {
            return Err(CHANGED_ON_DISK.to_string());
        }
    }
    let bytes = text_codec::encode(content, encoding)?;
    if let Some(parent) = full.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&full, &bytes).map_err(|e| e.to_string())?;
    if stage {
        git_cli::run(
            repo_path,
            &["--literal-pathspecs", "add", "-f", "--", path],
            None,
        )?;
    }
    hash(&bytes)
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Ours,
    Theirs,
    Delete,
}

fn delete(repo_path: &str, path: &str) -> Result<(), String> {
    match std::fs::remove_file(Path::new(repo_path).join(path)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
        _ => {}
    }
    git_cli::run(
        repo_path,
        &["update-index", "--force-remove", "--", path],
        None,
    )?;
    Ok(())
}

/// Resolves by taking a whole side. A side that deleted the file deletes it.
pub fn resolve_side(repo_path: &str, path: &str, side: Side) -> Result<(), String> {
    let [_, ours, theirs] = stages(repo_path, path)?;
    let (flag, stage) = match side {
        Side::Ours => ("--ours", ours),
        Side::Theirs => ("--theirs", theirs),
        Side::Delete => return delete(repo_path, path),
    };
    if stage.is_none() {
        return delete(repo_path, path);
    }
    git_cli::run(
        repo_path,
        &["--literal-pathspecs", "checkout", flag, "--", path],
        None,
    )?;
    git_cli::run(
        repo_path,
        &["--literal-pathspecs", "add", "-f", "--", path],
        None,
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git_cli::test_support::TempRepo;

    /// Merges a branch holding `theirs` into one holding `ours`. `None` deletes the file.
    fn conflicted(name: &str, base: &[u8], ours: Option<&[u8]>, theirs: Option<&[u8]>) -> TempRepo {
        let repo = TempRepo::new(name);
        let apply = |contents: Option<&[u8]>| match contents {
            Some(contents) => repo.write("a.txt", contents),
            None => std::fs::remove_file(repo.path.join("a.txt")).unwrap(),
        };
        repo.write("a.txt", base);
        repo.commit_all("base");
        repo.git(&["checkout", "-q", "-b", "feature"]);
        apply(theirs);
        repo.commit_all("theirs");
        repo.git(&["checkout", "-q", "main"]);
        apply(ours);
        repo.commit_all("ours");
        repo.git(&["merge", "feature"]);
        repo
    }

    fn still_conflicted(repo: &TempRepo) -> bool {
        !repo.git(&["ls-files", "-u"]).is_empty()
    }

    #[test]
    fn loads_exact_stage_texts_and_change_ranges() {
        let repo = conflicted(
            "load",
            b"one\r\ntwo\r\nthree",
            Some(b"one\r\nOURS\r\nthree"),
            Some(b"one\r\nTHEIRS\r\nthree\r\nfour"),
        );
        let document = load(&repo.root(), "a.txt").unwrap();
        assert_eq!(document.base, "one\r\ntwo\r\nthree");
        assert_eq!(document.ours, "one\r\nOURS\r\nthree");
        assert_eq!(
            document.ours_changes,
            vec![Change {
                base_start: 1,
                base_len: 1,
                side_start: 1,
                side_len: 1
            }]
        );
        assert!(!document.binary);
        assert!(!document.working_modified);
    }

    #[test]
    fn notices_hand_edits_on_disk() {
        let repo = conflicted("edited", b"a\n", Some(b"b\n"), Some(b"c\n"));
        repo.write("a.txt", "mine\n");
        assert!(load(&repo.root(), "a.txt").unwrap().working_modified);
    }

    #[test]
    fn save_stages_only_when_asked_and_keeps_bytes() {
        let repo = conflicted("save", b"a\r\n", Some(b"b\r\n"), Some(b"c\r\n"));
        let root = repo.root();
        let document = load(&root, "a.txt").unwrap();
        let expected = document.working_hash.as_deref();

        let next = save(&root, "a.txt", "x\r\ny", document.encoding, expected, false).unwrap();
        assert!(still_conflicted(&repo));
        assert_eq!(
            save(&root, "a.txt", "z", document.encoding, expected, true),
            Err(CHANGED_ON_DISK.to_string())
        );
        save(
            &root,
            "a.txt",
            "x\r\ny",
            document.encoding,
            Some(&next),
            true,
        )
        .unwrap();
        assert!(!still_conflicted(&repo));
        assert_eq!(repo.read("a.txt"), b"x\r\ny");
    }

    #[test]
    fn deleted_by_them_can_keep_or_delete() {
        let keep = conflicted("keep", b"a\n", Some(b"b\n"), None);
        let document = load(&keep.root(), "a.txt").unwrap();
        assert!(document.ours_exists && !document.theirs_exists);
        resolve_side(&keep.root(), "a.txt", Side::Ours).unwrap();
        assert_eq!(keep.read("a.txt"), b"b\n");
        assert!(!still_conflicted(&keep));

        let drop = conflicted("drop", b"a\n", Some(b"b\n"), None);
        resolve_side(&drop.root(), "a.txt", Side::Theirs).unwrap();
        assert!(!drop.path.join("a.txt").exists());
        assert!(!still_conflicted(&drop));
    }

    #[test]
    fn binary_conflicts_resolve_by_side() {
        let repo = conflicted("binary", b"a\0", Some(b"b\0"), Some(b"c\0"));
        assert!(load(&repo.root(), "a.txt").unwrap().binary);
        resolve_side(&repo.root(), "a.txt", Side::Theirs).unwrap();
        assert_eq!(repo.read("a.txt"), b"c\0");
        assert!(!still_conflicted(&repo));
    }
}
