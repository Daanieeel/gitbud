//! The command-line launchers of the supported editors: whether they are there, and linking the
//! one an installed editor ships into a directory of the user's own that GitBud searches.

use crate::tool_path::{self, Platform};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// What GitBud links on macOS.
#[derive(Clone, Copy)]
enum MacCli {
    /// A launcher inside the `.app` bundle, linked as it is.
    Bundled(&'static str),
    /// JetBrains IDEs ship no launcher that survives being linked; this writes the `open -na`
    /// script JetBrains documents instead.
    OpenScript,
}

pub struct Editor {
    /// Must match the ids in `src/lib/editors.ts`.
    pub id: &'static str,
    pub name: &'static str,
    pub command: &'static str,
    /// Bundle names without `.app`, most common first.
    mac_apps: &'static [&'static str],
    mac_cli: MacCli,
    /// Where the editor's own launcher or executable lives. `{local}`, `{programfiles}`,
    /// `{home}` and `{root}` are filled in, and a segment ending in `*` matches by prefix.
    windows: &'static [&'static str],
    linux: &'static [&'static str],
}

macro_rules! jetbrains {
    ($id:literal, $name:literal, $command:literal, $apps:expr, $dir:literal, $linux_dir:literal, $snap:literal, $flatpak:literal) => {
        Editor {
            id: $id,
            name: $name,
            command: $command,
            mac_apps: $apps,
            mac_cli: MacCli::OpenScript,
            windows: &[
                concat!("{local}/JetBrains/Toolbox/scripts/", $command, ".cmd"),
                concat!(
                    "{programfiles}/JetBrains/",
                    $dir,
                    "*/bin/",
                    $command,
                    "64.exe"
                ),
                concat!("{local}/Programs/", $dir, "*/bin/", $command, "64.exe"),
            ],
            linux: &[
                concat!("{home}/.local/share/JetBrains/Toolbox/scripts/", $command),
                concat!("{root}/opt/", $linux_dir, "*/bin/", $command, ".sh"),
                concat!("{root}/snap/bin/", $snap),
                concat!("{root}/var/lib/flatpak/exports/bin/", $flatpak),
                concat!("{home}/.local/share/flatpak/exports/bin/", $flatpak),
            ],
        }
    };
}

pub const EDITORS: &[Editor] = &[
    Editor {
        id: "vscode",
        name: "Visual Studio Code",
        command: "code",
        mac_apps: &["Visual Studio Code"],
        mac_cli: MacCli::Bundled("Contents/Resources/app/bin/code"),
        windows: &[
            "{local}/Programs/Microsoft VS Code/bin/code.cmd",
            "{programfiles}/Microsoft VS Code/bin/code.cmd",
        ],
        linux: &[
            "{root}/usr/share/code/bin/code",
            "{root}/opt/visual-studio-code/bin/code",
            "{root}/snap/bin/code",
            "{root}/var/lib/flatpak/exports/bin/com.visualstudio.code",
            "{home}/.local/share/flatpak/exports/bin/com.visualstudio.code",
        ],
    },
    jetbrains!(
        "webstorm",
        "WebStorm",
        "webstorm",
        &["WebStorm"],
        "WebStorm",
        "WebStorm",
        "webstorm",
        "com.jetbrains.WebStorm"
    ),
    jetbrains!(
        "rustrover",
        "RustRover",
        "rustrover",
        &["RustRover"],
        "RustRover",
        "RustRover",
        "rustrover",
        "com.jetbrains.RustRover"
    ),
    jetbrains!(
        "intellij",
        "IntelliJ IDEA",
        "idea",
        &[
            "IntelliJ IDEA",
            "IntelliJ IDEA Ultimate",
            "IntelliJ IDEA CE"
        ],
        "IntelliJ IDEA",
        "idea",
        "intellij-idea-community",
        "com.jetbrains.IntelliJ-IDEA-Community"
    ),
    jetbrains!(
        "clion",
        "CLion",
        "clion",
        &["CLion"],
        "CLion",
        "clion",
        "clion",
        "com.jetbrains.CLion"
    ),
    jetbrains!(
        "pycharm",
        "PyCharm",
        "pycharm",
        &[
            "PyCharm",
            "PyCharm Professional Edition",
            "PyCharm CE",
            "PyCharm Community Edition"
        ],
        "PyCharm",
        "pycharm",
        "pycharm-community",
        "com.jetbrains.PyCharm-Community"
    ),
    jetbrains!(
        "phpstorm",
        "PhpStorm",
        "phpstorm",
        &["PhpStorm"],
        "PhpStorm",
        "PhpStorm",
        "phpstorm",
        "com.jetbrains.PhpStorm"
    ),
    jetbrains!(
        "rider",
        "Rider",
        "rider",
        &["Rider"],
        "JetBrains Rider",
        "JetBrains Rider",
        "rider",
        "com.jetbrains.Rider"
    ),
    jetbrains!(
        "goland",
        "GoLand",
        "goland",
        &["GoLand"],
        "GoLand",
        "GoLand",
        "goland",
        "com.jetbrains.GoLand"
    ),
    Editor {
        id: "androidstudio",
        name: "Android Studio",
        command: "studio",
        mac_apps: &["Android Studio"],
        mac_cli: MacCli::OpenScript,
        windows: &[
            "{local}/JetBrains/Toolbox/scripts/studio.cmd",
            "{programfiles}/Android/Android Studio/bin/studio64.exe",
        ],
        linux: &[
            "{home}/.local/share/JetBrains/Toolbox/scripts/studio",
            "{root}/opt/android-studio/bin/studio.sh",
            "{home}/android-studio/bin/studio.sh",
            "{root}/snap/bin/android-studio",
            "{root}/var/lib/flatpak/exports/bin/com.google.AndroidStudio",
        ],
    },
    Editor {
        id: "xcode",
        name: "Xcode",
        command: "xed",
        mac_apps: &["Xcode"],
        mac_cli: MacCli::Bundled("Contents/Developer/usr/bin/xed"),
        windows: &[],
        linux: &[],
    },
    Editor {
        id: "zed",
        name: "Zed",
        command: "zed",
        mac_apps: &["Zed"],
        mac_cli: MacCli::Bundled("Contents/MacOS/cli"),
        windows: &[
            "{local}/Programs/Zed/bin/zed.exe",
            "{programfiles}/Zed/bin/zed.exe",
        ],
        linux: &[
            "{home}/.local/zed.app/bin/zed",
            "{root}/usr/lib/zed/bin/zed",
            "{root}/var/lib/flatpak/exports/bin/dev.zed.Zed",
            "{home}/.local/share/flatpak/exports/bin/dev.zed.Zed",
        ],
    },
    Editor {
        id: "sublime",
        name: "Sublime Text",
        command: "subl",
        mac_apps: &["Sublime Text"],
        mac_cli: MacCli::Bundled("Contents/SharedSupport/bin/subl"),
        windows: &[
            "{programfiles}/Sublime Text/subl.exe",
            "{programfiles}/Sublime Text 3/subl.exe",
        ],
        linux: &[
            "{root}/opt/sublime_text/sublime_text",
            "{root}/snap/bin/subl",
            "{root}/var/lib/flatpak/exports/bin/com.sublimetext.three",
        ],
    },
    Editor {
        id: "cursor",
        name: "Cursor",
        command: "cursor",
        mac_apps: &["Cursor"],
        mac_cli: MacCli::Bundled("Contents/Resources/app/bin/cursor"),
        windows: &[
            "{local}/Programs/cursor/resources/app/bin/cursor.cmd",
            "{programfiles}/cursor/resources/app/bin/cursor.cmd",
        ],
        linux: &[
            "{root}/usr/share/cursor/bin/cursor",
            "{root}/opt/cursor/bin/cursor",
            "{root}/opt/Cursor/resources/app/bin/cursor",
        ],
    },
];

pub fn find_editor(id: &str) -> Option<&'static Editor> {
    EDITORS.iter().find(|e| e.id == id)
}

/// The directories installs are looked for in and written to. Tests point them at temp dirs.
pub struct Roots {
    pub platform: Platform,
    pub root: PathBuf,
    pub home: PathBuf,
    pub local: PathBuf,
    pub program_files: Vec<PathBuf>,
    /// Where GitBud puts the launchers it links.
    pub bin: PathBuf,
}

impl Roots {
    pub fn current() -> Self {
        let platform = Platform::current();
        let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
        Roots {
            platform,
            root: PathBuf::from("/"),
            home: dirs::home_dir().unwrap_or_default(),
            local: env("LOCALAPPDATA").unwrap_or_default(),
            program_files: ["ProgramFiles", "ProgramFiles(x86)"]
                .into_iter()
                .filter_map(env)
                .collect(),
            bin: tool_path::user_bin_dir().unwrap_or_default(),
        }
    }

    fn expand(&self, pattern: &str) -> Vec<PathBuf> {
        let (first, rest) = pattern.split_once('/').unwrap_or((pattern, ""));
        let starts: Vec<PathBuf> = match first {
            "{root}" => vec![self.root.clone()],
            "{home}" => vec![self.home.clone()],
            "{local}" => vec![self.local.clone()],
            "{programfiles}" => self.program_files.clone(),
            other => vec![PathBuf::from(other)],
        };
        rest.split('/').fold(starts, |paths, segment| {
            paths
                .iter()
                .flat_map(|path| match segment.strip_suffix('*') {
                    Some(prefix) => children_starting_with(path, prefix),
                    None => vec![path.join(segment)],
                })
                .collect()
        })
    }

    /// The installed `.app` bundle of an editor.
    pub fn mac_app(&self, editor: &Editor) -> Option<PathBuf> {
        let folders = [
            self.root.join("Applications"),
            self.home.join("Applications"),
        ];
        // Bound first: the iterator borrows `folders`, which a tail expression would outlive.
        let found = editor
            .mac_apps
            .iter()
            .flat_map(|name| folders.iter().map(move |f| f.join(format!("{name}.app"))))
            .find(|app| app.is_dir());
        found
    }

    /// What a launcher would be linked from, `None` when the editor isn't installed.
    fn source(&self, editor: &Editor) -> Option<PathBuf> {
        let patterns = match self.platform {
            Platform::Mac => {
                let app = self.mac_app(editor)?;
                return match editor.mac_cli {
                    MacCli::Bundled(relative) => Some(app.join(relative)).filter(|p| p.is_file()),
                    MacCli::OpenScript => Some(app),
                };
            }
            Platform::Windows => editor.windows,
            Platform::Linux => editor.linux,
        };
        patterns
            .iter()
            .flat_map(|p| self.expand(p))
            .find(|p| p.is_file())
    }

    fn supports(&self, editor: &Editor) -> bool {
        match self.platform {
            Platform::Mac => true,
            Platform::Windows => !editor.windows.is_empty(),
            Platform::Linux => !editor.linux.is_empty(),
        }
    }
}

/// Newest version first, as far as the folder names tell ("IntelliJ IDEA 2026.2").
fn children_starting_with(dir: &Path, prefix: &str) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(prefix))
        .map(|entry| entry.path())
        .collect();
    found.sort();
    found.reverse();
    found
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CliState {
    Installed,
    Missing,
    AppMissing,
    Unsupported,
}

#[derive(Debug, Clone, Serialize)]
pub struct EditorCliStatus {
    pub state: CliState,
    pub command: String,
    pub editor_name: String,
}

fn state(editor: &Editor, roots: &Roots, search: &[PathBuf]) -> CliState {
    // macOS ships an `xed` stub with or without Xcode.
    if editor.id == "xcode" && roots.platform == Platform::Mac && roots.mac_app(editor).is_none() {
        return CliState::AppMissing;
    }
    if tool_path::find_in(search, editor.command, roots.platform).is_some() {
        return CliState::Installed;
    }
    if !roots.supports(editor) {
        return CliState::Unsupported;
    }
    match roots.source(editor) {
        Some(_) => CliState::Missing,
        None => CliState::AppMissing,
    }
}

fn shell_quote(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', r"'\''"))
}

/// The script to write at the target, or `None` to link the source itself.
fn script_for(editor: &Editor, platform: Platform, source: &Path) -> Option<String> {
    let is_exe = source
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    match platform {
        // `start` returns at once, so no hidden shell outlives the editor's launch.
        Platform::Windows if is_exe => Some(format!(
            "@echo off\r\nstart \"\" \"{}\" %*\r\n",
            source.display()
        )),
        Platform::Windows => Some(format!("@echo off\r\n\"{}\" %*\r\n", source.display())),
        Platform::Mac => matches!(editor.mac_cli, MacCli::OpenScript).then(|| {
            format!(
                "#!/bin/sh\nexec open -na {} --args \"$@\"\n",
                shell_quote(source)
            )
        }),
        Platform::Linux => None,
    }
}

fn already_exists(target: &Path) -> String {
    format!(
        "{} already exists and is something else, so it was left alone. Remove it and try again.",
        target.display()
    )
}

fn write_script(target: &Path, script: &str) -> Result<(), String> {
    use std::io::Write;
    if std::fs::read_to_string(target).is_ok_and(|existing| existing == script) {
        return Ok(());
    }
    // `create_new` refuses anything already there, a dangling link included.
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => already_exists(target),
            _ => format!("Couldn't write {}: {e}", target.display()),
        })?;
    file.write_all(script.as_bytes())
        .map_err(|e| format!("Couldn't write {}: {e}", target.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(target, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(unix)]
fn link(source: &Path, target: &Path) -> Result<(), String> {
    if std::fs::read_link(target).is_ok_and(|existing| existing == source) {
        return Ok(());
    }
    std::os::unix::fs::symlink(source, target).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => already_exists(target),
        _ => format!("Couldn't link {}: {e}", target.display()),
    })
}

/// Windows only ever gets a script: links there need extra privileges.
#[cfg(not(unix))]
fn link(_source: &Path, target: &Path) -> Result<(), String> {
    Err(format!("Couldn't link {}", target.display()))
}

/// Links the editor's launcher into `roots.bin` and returns where it went.
fn install_into(editor: &Editor, roots: &Roots) -> Result<PathBuf, String> {
    if !roots.supports(editor) {
        return Err(format!("{} is only available on macOS", editor.name));
    }
    let source = roots.source(editor).ok_or_else(|| {
        format!(
            "{} doesn't seem to be installed. Install it first, then try again.",
            editor.name
        )
    })?;
    std::fs::create_dir_all(&roots.bin)
        .map_err(|e| format!("Couldn't create {}: {e}", roots.bin.display()))?;
    let file_name = if roots.platform == Platform::Windows {
        format!("{}.cmd", editor.command)
    } else {
        editor.command.to_string()
    };
    let target = roots.bin.join(file_name);
    match script_for(editor, roots.platform, &source) {
        Some(script) => write_script(&target, &script)?,
        None => link(&source, &target)?,
    }
    Ok(target)
}

fn search_dirs() -> Vec<PathBuf> {
    std::env::split_paths(&tool_path::augmented_path()).collect()
}

/// `None` for a custom editor, which GitBud launches by its path.
#[tauri::command]
pub async fn get_editor_cli_status(editor: String) -> Result<Option<EditorCliStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        find_editor(&editor).map(|editor| EditorCliStatus {
            state: state(editor, &Roots::current(), &search_dirs()),
            command: editor.command.to_string(),
            editor_name: editor.name.to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_editor_cli(editor: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let editor = find_editor(&editor).ok_or_else(|| format!("Unknown editor: {editor}"))?;
        install_into(editor, &Roots::current()).map(|path| path.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch {
        dir: PathBuf,
    }

    impl Scratch {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "gitbud-test-editorcli-{name}-{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            std::fs::create_dir_all(&dir).unwrap();
            Self { dir }
        }

        fn roots(&self, platform: Platform) -> Roots {
            Roots {
                platform,
                root: self.dir.join("root"),
                home: self.dir.join("home"),
                local: self.dir.join("local"),
                program_files: vec![self.dir.join("pf")],
                bin: self.dir.join("bin"),
            }
        }

        fn file(&self, relative: &str) -> PathBuf {
            let path = self.dir.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, "#!/bin/sh\n").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            path
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn editor(id: &str) -> &'static Editor {
        find_editor(id).unwrap()
    }

    #[test]
    fn a_missing_app_is_not_offered_a_cli_install() {
        let scratch = Scratch::new("noapp");
        for platform in [Platform::Mac, Platform::Windows, Platform::Linux] {
            let roots = scratch.roots(platform);
            assert_eq!(state(editor("vscode"), &roots, &[]), CliState::AppMissing);
            assert!(install_into(editor("vscode"), &roots).is_err());
        }
        assert_eq!(
            state(editor("xcode"), &scratch.roots(Platform::Linux), &[]),
            CliState::Unsupported
        );
    }

    #[test]
    fn windows_gets_a_shim_for_a_versioned_jetbrains_install() {
        let scratch = Scratch::new("windows");
        scratch.file("pf/JetBrains/IntelliJ IDEA 2025.1/bin/idea64.exe");
        scratch.file("pf/JetBrains/IntelliJ IDEA 2026.2/bin/idea64.exe");
        let roots = scratch.roots(Platform::Windows);
        assert_eq!(state(editor("intellij"), &roots, &[]), CliState::Missing);

        let target = install_into(editor("intellij"), &roots).unwrap();
        assert_eq!(target, roots.bin.join("idea.cmd"));
        let script = std::fs::read_to_string(&target).unwrap();
        assert!(script.contains("start \"\""));
        assert!(script.contains("IntelliJ IDEA 2026.2"));
    }

    #[cfg(unix)]
    #[test]
    fn mac_links_the_launcher_inside_the_bundle() {
        let scratch = Scratch::new("mac");
        let shipped = scratch
            .file("root/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code");
        let roots = scratch.roots(Platform::Mac);
        let search = [roots.bin.clone()];
        assert_eq!(state(editor("vscode"), &roots, &search), CliState::Missing);

        let target = install_into(editor("vscode"), &roots).unwrap();
        assert_eq!(std::fs::read_link(&target).unwrap(), shipped);
        assert_eq!(
            state(editor("vscode"), &roots, &search),
            CliState::Installed
        );
        // Installing twice is fine.
        assert!(install_into(editor("vscode"), &roots).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn mac_writes_an_open_script_for_jetbrains() {
        let scratch = Scratch::new("mac-jetbrains");
        std::fs::create_dir_all(scratch.dir.join("home/Applications/PyCharm CE.app")).unwrap();
        let roots = scratch.roots(Platform::Mac);
        let target = install_into(editor("pycharm"), &roots).unwrap();
        let script = std::fs::read_to_string(target).unwrap();
        assert!(script.contains("exec open -na"));
        assert!(script.contains("PyCharm CE.app"));
    }

    #[cfg(unix)]
    #[test]
    fn a_different_existing_file_is_never_overwritten() {
        let scratch = Scratch::new("exists");
        scratch.file("root/usr/share/code/bin/code");
        std::fs::create_dir_all(scratch.dir.join("home/Applications/GoLand.app")).unwrap();
        for (id, command, platform) in [
            ("vscode", "code", Platform::Linux),
            ("goland", "goland", Platform::Mac),
        ] {
            let roots = scratch.roots(platform);
            std::fs::create_dir_all(&roots.bin).unwrap();
            std::fs::write(roots.bin.join(command), "mine").unwrap();
            assert!(install_into(editor(id), &roots).is_err());
            assert_eq!(
                std::fs::read_to_string(roots.bin.join(command)).unwrap(),
                "mine"
            );
        }
    }
}
