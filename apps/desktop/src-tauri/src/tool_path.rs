//! Where to look for external tools. GUI apps launched from Finder, the Dock, systemd or the
//! Windows shell never source a shell profile, and a running process never picks up a PATH that
//! an installer changed after launch, so GitBud extends its own PATH with the known locations.

use crate::process_ext::NoWindowExt;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    Mac,
    Windows,
    Linux,
}

impl Platform {
    pub const fn current() -> Self {
        if cfg!(target_os = "macos") {
            Platform::Mac
        } else if cfg!(target_os = "windows") {
            Platform::Windows
        } else {
            Platform::Linux
        }
    }
}

/// The user's own directory for the editor launchers GitBud links. Never needs elevation.
pub fn user_bin_dir() -> Option<PathBuf> {
    if Platform::current() == Platform::Windows {
        return std::env::var_os("LOCALAPPDATA")
            .map(|local| PathBuf::from(local).join("GitBud").join("bin"));
    }
    dirs::home_dir().map(|home| home.join(".local").join("bin"))
}

/// Install locations that may be missing from the inherited PATH.
fn extra_dirs() -> Vec<PathBuf> {
    let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let mut dirs: Vec<PathBuf> = Vec::new();
    match Platform::current() {
        Platform::Mac => dirs.extend(
            [
                "/opt/homebrew/bin",
                "/opt/homebrew/sbin",
                "/usr/local/bin",
                "/usr/local/sbin",
            ]
            .map(PathBuf::from),
        ),
        Platform::Linux => dirs.extend(
            [
                "/home/linuxbrew/.linuxbrew/bin",
                "/home/linuxbrew/.linuxbrew/sbin",
                "/usr/local/bin",
            ]
            .map(PathBuf::from),
        ),
        Platform::Windows => {
            for root in ["ProgramFiles", "ProgramFiles(x86)"]
                .into_iter()
                .filter_map(env)
            {
                dirs.push(root.join("GnuPG").join("bin"));
                dirs.push(root.join("Git LFS"));
            }
            if let Some(local) = env("LOCALAPPDATA") {
                dirs.push(local.join("Microsoft").join("WinGet").join("Links"));
                dirs.push(local.join("Microsoft").join("WindowsApps"));
            }
            if let Some(profile) = env("USERPROFILE") {
                dirs.push(profile.join("scoop").join("shims"));
            }
            if let Some(data) = env("ProgramData") {
                dirs.push(data.join("chocolatey").join("bin"));
            }
        }
    }
    dirs.extend(user_bin_dir());
    dirs
}

/// `path` with every entry of `extra` it lacks appended. Appended, never prepended, so an entry
/// the user already has on PATH still wins.
fn append_missing(path: Option<OsString>, extra: Vec<PathBuf>) -> OsString {
    let mut dirs: Vec<PathBuf> = path
        .as_ref()
        .map(|p| std::env::split_paths(p).collect())
        .unwrap_or_default();
    for dir in extra {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    std::env::join_paths(dirs).unwrap_or_else(|_| path.unwrap_or_default())
}

pub fn augmented_path() -> OsString {
    append_missing(std::env::var_os("PATH"), extra_dirs())
}

/// Extends this process's own PATH, so every child (git and the filters it spawns included)
/// sees the same tools. Call once at startup, before other threads exist.
pub fn extend_process_path() {
    std::env::set_var("PATH", augmented_path());
}

/// Picks up what an installer just added, without restarting the app. Only Windows changes the
/// PATH on install; elsewhere packages land in directories that are already searched.
pub fn refresh_after_install() {
    if Platform::current() != Platform::Windows {
        return;
    }
    let keys = [
        r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        r"HKCU\Environment",
    ];
    let registry = keys
        .iter()
        .filter_map(|key| {
            let output = Command::new("reg")
                .args(["query", key, "/v", "Path"])
                .no_window()
                .output()
                .ok()?;
            parse_reg_path(&String::from_utf8_lossy(&output.stdout), |name| {
                std::env::var(name).ok()
            })
        })
        .flat_map(|value| std::env::split_paths(&value).collect::<Vec<_>>())
        .collect();
    std::env::set_var("PATH", append_missing(Some(augmented_path()), registry));
}

/// The `Path` value out of `reg query` output, with its `%VAR%` references expanded.
fn parse_reg_path(output: &str, var: impl Fn(&str) -> Option<String>) -> Option<String> {
    output.lines().find_map(|line| {
        let line = line.trim();
        if !line.to_ascii_lowercase().starts_with("path ") {
            return None;
        }
        let (_, value) = line
            .split_once("REG_EXPAND_SZ")
            .or_else(|| line.split_once("REG_SZ"))?;
        Some(expand_vars(value.trim(), &var))
    })
}

fn expand_vars(value: &str, var: &impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = value;
    while let Some((before, after)) = rest.split_once('%') {
        out.push_str(before);
        let Some((name, tail)) = after.split_once('%') else {
            out.push('%');
            rest = after;
            break;
        };
        match var(name) {
            Some(expanded) => out.push_str(&expanded),
            None => out.push_str(&format!("%{name}%")),
        }
        rest = tail;
    }
    out.push_str(rest);
    out
}

fn is_executable(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        path.is_file()
    }
}

/// The first executable called `name` in `dirs`. Windows needs the extension spelled out:
/// `Command::new("code")` never finds `code.cmd`.
pub fn find_in(dirs: &[PathBuf], name: &str, platform: Platform) -> Option<PathBuf> {
    let extensions: &[&str] = if platform == Platform::Windows {
        &[".exe", ".cmd", ".bat"]
    } else {
        &[""]
    };
    dirs.iter()
        .flat_map(|dir| {
            extensions
                .iter()
                .map(move |ext| dir.join(format!("{name}{ext}")))
        })
        .find(|candidate| is_executable(candidate))
}

pub fn find_program(name: &str) -> Option<PathBuf> {
    let dirs: Vec<PathBuf> = std::env::split_paths(&augmented_path()).collect();
    find_in(&dirs, name, Platform::current())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_expands_the_registry_path() {
        let output = "\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\Tools;%NOPE%\r\n";
        let parsed = parse_reg_path(output, |name| {
            (name == "USERPROFILE").then(|| "C:\\Users\\a".to_string())
        });
        assert_eq!(
            parsed.as_deref(),
            Some("C:\\Users\\a\\bin;C:\\Tools;%NOPE%")
        );
        assert_eq!(parse_reg_path("ERROR: not found", |_| None), None);
    }

    #[test]
    fn appending_keeps_order_and_skips_duplicates() {
        let base = std::env::join_paths(["/a", "/b"]).unwrap();
        let joined = append_missing(Some(base), vec!["/b".into(), "/c".into()]);
        let dirs: Vec<_> = std::env::split_paths(&joined).collect();
        assert_eq!(dirs, ["/a", "/b", "/c"].map(PathBuf::from));
    }

    #[test]
    fn windows_lookup_tries_executable_extensions() {
        let dir = std::env::temp_dir().join(format!("gitbud-test-toolpath-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let shim = dir.join("code.cmd");
        std::fs::write(&shim, "@echo off").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&shim, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let dirs = vec![dir.clone()];
        assert_eq!(find_in(&dirs, "code", Platform::Windows), Some(shim));
        assert_eq!(find_in(&dirs, "code", Platform::Linux), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
