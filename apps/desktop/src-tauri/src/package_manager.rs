//! One-click installs of the external tools GitBud can use, through whatever package manager
//! this machine has.

use crate::process_ext::NoWindowExt;
use crate::signing::{command_with_path, output_error};
use crate::tool_path::{self, Platform};
use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Tool {
    Gpg,
    GitLfs,
}

impl Tool {
    fn name(self) -> &'static str {
        match self {
            Tool::Gpg => "GnuPG",
            Tool::GitLfs => "Git LFS",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Manager {
    Brew,
    Winget,
    Scoop,
    Choco,
    Apt,
    Dnf,
    Pacman,
    Zypper,
    Apk,
}

impl Manager {
    /// The managers of a platform, most preferred first.
    fn for_platform(platform: Platform) -> &'static [Manager] {
        match platform {
            Platform::Mac => &[Manager::Brew],
            Platform::Windows => &[Manager::Winget, Manager::Scoop, Manager::Choco],
            // The distro's own manager first; Linuxbrew only where there is none of those.
            Platform::Linux => &[
                Manager::Apt,
                Manager::Dnf,
                Manager::Pacman,
                Manager::Zypper,
                Manager::Apk,
                Manager::Brew,
            ],
        }
    }

    fn program(self) -> &'static str {
        match self {
            Manager::Brew => "brew",
            Manager::Winget => "winget",
            Manager::Scoop => "scoop",
            Manager::Choco => "choco",
            Manager::Apt => "apt-get",
            Manager::Dnf => "dnf",
            Manager::Pacman => "pacman",
            Manager::Zypper => "zypper",
            Manager::Apk => "apk",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Manager::Brew => "Homebrew",
            Manager::Winget => "winget",
            Manager::Scoop => "Scoop",
            Manager::Choco => "Chocolatey",
            Manager::Apt => "apt",
            Manager::Dnf => "dnf",
            Manager::Pacman => "pacman",
            Manager::Zypper => "zypper",
            Manager::Apk => "apk",
        }
    }

    fn package(self, tool: Tool) -> &'static str {
        match (tool, self) {
            (Tool::Gpg, Manager::Winget) => "GnuPG.GnuPG",
            (Tool::Gpg, Manager::Dnf) => "gnupg2",
            (Tool::Gpg, Manager::Zypper) => "gpg2",
            (Tool::Gpg, _) => "gnupg",
            (Tool::GitLfs, Manager::Winget) => "GitHub.GitLFS",
            (Tool::GitLfs, _) => "git-lfs",
        }
    }

    fn arguments(self, tool: Tool) -> Vec<&'static str> {
        let package = self.package(tool);
        match self {
            Manager::Brew | Manager::Scoop => vec!["install", package],
            Manager::Winget => vec![
                "install",
                "--id",
                package,
                "--exact",
                "--source",
                "winget",
                "--silent",
                "--accept-package-agreements",
                "--accept-source-agreements",
            ],
            Manager::Choco => vec!["install", package, "-y", "--no-progress"],
            Manager::Apt | Manager::Dnf => vec!["install", "-y", package],
            Manager::Pacman => vec!["-S", "--needed", "--noconfirm", package],
            Manager::Zypper => vec!["--non-interactive", "install", package],
            Manager::Apk => vec!["add", package],
        }
    }

    /// Linux system managers only work as root.
    fn needs_root(self) -> bool {
        matches!(
            self,
            Manager::Apt | Manager::Dnf | Manager::Pacman | Manager::Zypper | Manager::Apk
        )
    }
}

/// What installing a tool would do here, for labelling the button before it is pressed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InstallPlan {
    /// Display name of the package manager, `None` when the machine has none.
    pub manager: Option<String>,
    /// Whether GitBud can run the install itself.
    pub automatic: bool,
    /// The command to run by hand, for when GitBud can't (or the automatic install failed).
    pub manual_command: Option<String>,
    /// Why nothing can be installed.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct InstallOutcome {
    pub installed: bool,
    pub manual_command: Option<String>,
    pub message: Option<String>,
}

struct Steps {
    manager: Manager,
    /// Program and arguments GitBud runs itself.
    run: Option<Vec<String>>,
    manual: Option<String>,
}

fn steps(platform: Platform, tool: Tool, has: impl Fn(&str) -> bool) -> Option<Steps> {
    let manager = *Manager::for_platform(platform)
        .iter()
        .find(|m| has(m.program()))?;
    let mut command: Vec<String> = std::iter::once(manager.program())
        .chain(manager.arguments(tool))
        .map(str::to_string)
        .collect();
    let line = command.join(" ");

    if manager.needs_root() {
        // Never ask for a password ourselves: polkit's own dialog, or the user's terminal.
        let run = has("pkexec").then(|| {
            command.insert(0, "pkexec".to_string());
            command
        });
        return Some(Steps {
            manager,
            run,
            manual: Some(format!("sudo {line}")),
        });
    }
    Some(Steps {
        manager,
        run: Some(command),
        // Chocolatey needs an administrator terminal, which GitBud isn't.
        manual: (manager == Manager::Choco).then_some(line),
    })
}

fn missing_manager_message(platform: Platform, tool: Tool) -> String {
    let name = tool.name();
    match platform {
        Platform::Mac => format!(
            "Homebrew isn't installed. Get it from https://brew.sh, then try again, or install {name} manually."
        ),
        Platform::Windows => format!(
            "No package manager found. Install App Installer (winget) from the Microsoft Store, then try again, or install {name} manually."
        ),
        Platform::Linux => format!(
            "No supported package manager found (apt, dnf, pacman, zypper, apk or Homebrew). Install {name} manually."
        ),
    }
}

fn plan_for(platform: Platform, tool: Tool, has: impl Fn(&str) -> bool) -> InstallPlan {
    match steps(platform, tool, has) {
        Some(steps) => InstallPlan {
            manager: Some(steps.manager.label().to_string()),
            automatic: steps.run.is_some(),
            manual_command: steps.manual,
            error: None,
        },
        None => InstallPlan {
            manager: None,
            automatic: false,
            manual_command: None,
            error: Some(missing_manager_message(platform, tool)),
        },
    }
}

fn has_program(name: &str) -> bool {
    tool_path::find_program(name).is_some()
}

pub fn has_git_lfs() -> bool {
    command_with_path(&crate::settings::git_binary())
        .args(["lfs", "version"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn is_installed(tool: Tool) -> bool {
    match tool {
        Tool::Gpg => crate::signing::has_gpg(),
        Tool::GitLfs => has_git_lfs(),
    }
}

/// Git LFS also needs its filters registered in the global git config before git uses it.
fn finish_setup(tool: Tool) -> Result<(), String> {
    if tool != Tool::GitLfs {
        return Ok(());
    }
    let output = command_with_path(&crate::settings::git_binary())
        .args(["lfs", "install"])
        .output()
        .map_err(|e| format!("Git LFS is installed, but 'git lfs install' failed: {e}"))?;
    if output.status.success() {
        return Ok(());
    }
    Err(format!(
        "Git LFS is installed, but 'git lfs install' failed: {}",
        output_error(&output)
    ))
}

fn install(tool: Tool) -> Result<InstallOutcome, String> {
    let platform = Platform::current();
    let steps = steps(platform, tool, has_program)
        .ok_or_else(|| missing_manager_message(platform, tool))?;
    let Some(command) = steps.run else {
        return Ok(InstallOutcome {
            installed: false,
            manual_command: steps.manual,
            message: None,
        });
    };

    // The full path: Scoop is a `.cmd` shim, which a bare name never resolves to on Windows.
    let program = tool_path::find_program(&command[0])
        .ok_or_else(|| format!("Couldn't find {}", command[0]))?;
    let output = Command::new(program)
        .args(&command[1..])
        .env("PATH", tool_path::augmented_path())
        .no_window()
        .output()
        .map_err(|e| format!("Couldn't run {}: {e}", steps.manager.label()))?;

    // Judge by whether the tool is there now: winget, for one, exits nonzero when the package
    // is already installed.
    tool_path::refresh_after_install();
    if is_installed(tool) {
        finish_setup(tool)?;
        return Ok(InstallOutcome {
            installed: true,
            manual_command: None,
            message: None,
        });
    }

    let reason = if output.status.success() {
        format!(
            "{} finished, but {} still wasn't found. Restarting GitBud may help.",
            steps.manager.label(),
            tool.name()
        )
    } else {
        output_error(&output)
    };
    match steps.manual {
        Some(manual) => Ok(InstallOutcome {
            installed: false,
            manual_command: Some(manual),
            message: Some(reason),
        }),
        None => Err(reason),
    }
}

#[tauri::command]
pub async fn get_install_plan(tool: Tool) -> Result<InstallPlan, String> {
    tauri::async_runtime::spawn_blocking(move || plan_for(Platform::current(), tool, has_program))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_tool(tool: Tool) -> Result<InstallOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || install(tool))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn has_lfs_binary() -> bool {
    tauri::async_runtime::spawn_blocking(has_git_lfs)
        .await
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn having<'a>(programs: &'a [&'a str]) -> impl Fn(&str) -> bool + 'a {
        move |name| programs.contains(&name)
    }

    #[test]
    fn windows_prefers_winget_then_scoop_then_chocolatey() {
        let label =
            |programs: &[&str]| plan_for(Platform::Windows, Tool::Gpg, having(programs)).manager;
        assert_eq!(
            label(&["choco", "scoop", "winget"]).as_deref(),
            Some("winget")
        );
        assert_eq!(label(&["choco", "scoop"]).as_deref(), Some("Scoop"));
        assert_eq!(label(&["choco", "brew"]).as_deref(), Some("Chocolatey"));
        assert_eq!(label(&["brew"]), None);
    }

    #[test]
    fn winget_installs_the_exact_package_ids() {
        for (tool, id) in [(Tool::Gpg, "GnuPG.GnuPG"), (Tool::GitLfs, "GitHub.GitLFS")] {
            let run = steps(Platform::Windows, tool, having(&["winget"]))
                .and_then(|s| s.run)
                .unwrap();
            assert_eq!(&run[..5], ["winget", "install", "--id", id, "--exact"]);
        }
    }

    #[test]
    fn linux_goes_through_pkexec_and_keeps_a_copyable_command() {
        let steps = steps(Platform::Linux, Tool::Gpg, having(&["dnf", "pkexec"])).unwrap();
        assert_eq!(
            steps.run.unwrap(),
            ["pkexec", "dnf", "install", "-y", "gnupg2"]
        );
        assert_eq!(steps.manual.as_deref(), Some("sudo dnf install -y gnupg2"));
    }

    #[test]
    fn linux_without_pkexec_only_shows_the_command() {
        let plan = plan_for(Platform::Linux, Tool::GitLfs, having(&["pacman"]));
        assert!(!plan.automatic);
        assert_eq!(
            plan.manual_command.as_deref(),
            Some("sudo pacman -S --needed --noconfirm git-lfs")
        );
    }

    #[test]
    fn brew_runs_without_root() {
        let run = steps(Platform::Mac, Tool::Gpg, having(&["brew"]))
            .and_then(|s| s.run)
            .unwrap();
        assert_eq!(run, ["brew", "install", "gnupg"]);
    }

    #[test]
    fn a_machine_without_a_manager_gets_an_explanation() {
        for platform in [Platform::Mac, Platform::Windows, Platform::Linux] {
            let plan = plan_for(platform, Tool::Gpg, |_| false);
            assert!(!plan.automatic);
            assert!(plan.error.unwrap().contains("GnuPG"));
        }
    }
}
