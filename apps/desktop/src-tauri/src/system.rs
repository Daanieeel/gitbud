use crate::editor_cli;
#[cfg(not(target_os = "macos"))]
use crate::process_ext::NoWindowExt;
#[cfg(target_os = "macos")]
use base64::{engine::general_purpose::STANDARD, Engine};
use std::process::Command;

/// Opens `path` in the user's chosen editor. `editor` is one of the ids in `editor_cli`, or
/// `"custom"`, in which case `custom_app_path` is the absolute path to an app bundle (macOS
/// `.app`) or executable (Windows `.exe`, Linux binary) the user picked via a file dialog.
pub fn open_in_editor(
    path: &str,
    editor: &str,
    custom_app_path: Option<&str>,
) -> Result<(), String> {
    if editor == "custom" {
        let app_path = custom_app_path.ok_or("No custom editor configured")?;
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .args(["-a", app_path, path])
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        #[cfg(not(target_os = "macos"))]
        {
            let mut command = Command::new(app_path);
            command.arg(path);
            // Only scripts get a console window of their own.
            let app = app_path.to_ascii_lowercase();
            if app.ends_with(".cmd") || app.ends_with(".bat") {
                command.no_window();
            }
            command.spawn().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }

    let editor =
        editor_cli::find_editor(editor).ok_or_else(|| format!("Unknown editor: {editor}"))?;
    launch(path, editor)
}

/// macOS opens the app itself, so it works without a command-line launcher.
#[cfg(target_os = "macos")]
fn launch(path: &str, editor: &editor_cli::Editor) -> Result<(), String> {
    let app = editor_cli::Roots::current()
        .mac_app(editor)
        .map(|app| app.display().to_string())
        .unwrap_or_else(|| editor.name.to_string());
    let output = Command::new("open")
        .args(["-a", &app, path])
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(format!(
            "Couldn't open {}: {}",
            editor.name,
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn launch(path: &str, editor: &editor_cli::Editor) -> Result<(), String> {
    let failure = || {
        format!(
            "Couldn't launch '{}'. Make sure {}'s command-line launcher is installed and on PATH.",
            editor.command, editor.name
        )
    };
    // The resolved path: Windows never finds a `.cmd` launcher by its bare name.
    let program = crate::tool_path::find_program(editor.command).ok_or_else(failure)?;
    Command::new(program)
        .arg(path)
        .no_window()
        .spawn()
        .map_err(|_| failure())?;
    Ok(())
}

/// Best-effort icon for a custom editor app, as a `data:image/png;base64,...` URI, or `None` if
/// it can't be found (no icon file, conversion failed, or unsupported platform). macOS only:
/// reads `CFBundleIconFile` from the bundle's `Info.plist` via `defaults`, then converts the
/// referenced `.icns` to PNG via `sips`, both of which ship with the OS.
#[cfg(target_os = "macos")]
pub fn get_app_icon(app_path: &str) -> Option<String> {
    let info_plist = format!("{app_path}/Contents/Info");
    let icon_file = Command::new("defaults")
        .args(["read", &info_plist, "CFBundleIconFile"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())?;
    let icon_file = if icon_file.ends_with(".icns") {
        icon_file
    } else {
        format!("{icon_file}.icns")
    };
    let icns_path = format!("{app_path}/Contents/Resources/{icon_file}");
    if !std::path::Path::new(&icns_path).exists() {
        return None;
    }

    let out_path = std::env::temp_dir().join(format!(
        "gitbud-editor-icon-{}.png",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos()
    ));
    let status = Command::new("sips")
        .args(["-s", "format", "png", &icns_path, "--out"])
        .arg(&out_path)
        .output()
        .ok()?;
    if !status.status.success() {
        return None;
    }
    let bytes = std::fs::read(&out_path).ok();
    let _ = std::fs::remove_file(&out_path);
    let bytes = bytes?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}

#[cfg(not(target_os = "macos"))]
pub fn get_app_icon(_app_path: &str) -> Option<String> {
    None
}

/// Opens the platform's default terminal app at `path`.
pub fn open_in_terminal(path: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-a", "Terminal", path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/c", "start", "cmd", "/k", "cd", "/d", path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("x-terminal-emulator")
            .arg("--working-directory")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
