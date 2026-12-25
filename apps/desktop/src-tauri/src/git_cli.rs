//! Small helpers around the `git` binary for the features that need its exact behaviour
//! (checkout filters, porcelain blame, ignore rules).

use crate::process_ext::NoWindowExt;
use std::io::Write;
use std::process::{Command, Output, Stdio};

/// Runs git in `repo_path`, feeding `stdin` when given, and returns the raw output whatever the
/// exit status is.
pub fn output(repo_path: &str, args: &[&str], stdin: Option<&[u8]>) -> Result<Output, String> {
    let mut child = Command::new("git")
        .args(args)
        .current_dir(repo_path)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(if stdin.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .no_window()
        .spawn()
        .map_err(|e| format!("Couldn't run git: {e}"))?;

    // Written from a thread: git may fill its output pipe before it has read all of its input.
    let writer = child.stdin.take().zip(stdin.map(<[u8]>::to_vec)).map(
        |(mut pipe, input): (std::process::ChildStdin, Vec<u8>)| {
            std::thread::spawn(move || {
                let _ = pipe.write_all(&input);
            })
        },
    );
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    Ok(out)
}

/// Like `output`, but a non-zero exit becomes an error carrying git's own message.
pub fn run(repo_path: &str, args: &[&str], stdin: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let out = output(repo_path, args, stdin)?;
    if out.status.success() {
        return Ok(out.stdout);
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
}

#[cfg(test)]
pub mod test_support {
    //! A throwaway repository in the temp dir, isolated from the user's git config.

    pub struct TempRepo {
        pub path: std::path::PathBuf,
    }

    impl TempRepo {
        pub fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "gitbud-test-{name}-{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            std::fs::create_dir_all(&path).unwrap();
            let temp = Self { path };
            temp.git(&["init", "-q", "-b", "main"]);
            for (key, value) in [
                ("user.name", "Test"),
                ("user.email", "test@example.com"),
                ("core.autocrlf", "false"),
                ("core.excludesFile", ".git/no-global-excludes"),
                ("commit.gpgsign", "false"),
                ("merge.conflictStyle", "merge"),
            ] {
                temp.git(&["config", key, value]);
            }
            temp
        }

        pub fn root(&self) -> String {
            self.path.to_string_lossy().to_string()
        }

        pub fn git(&self, args: &[&str]) -> String {
            let out = super::output(&self.root(), args, None).unwrap();
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        }

        pub fn write(&self, file: &str, contents: impl AsRef<[u8]>) {
            let full = self.path.join(file);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(full, contents).unwrap();
        }

        pub fn read(&self, file: &str) -> Vec<u8> {
            std::fs::read(self.path.join(file)).unwrap()
        }

        pub fn commit_all(&self, message: &str) -> String {
            self.git(&["add", "-A"]);
            self.git(&["commit", "-q", "-m", message]);
            self.git(&["rev-parse", "HEAD"])
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }
}
