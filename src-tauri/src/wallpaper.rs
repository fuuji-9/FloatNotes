//! The picture on the desktop, so that the editor's preview can show it.

use std::path::{Path, PathBuf};
use tauri::AppHandle;

/// Bigger than any sensible picture. Reading more would only slow the editor down.
const MOST_BYTES: u64 = 40_000_000;

/// macOS asks the user before an app may read these, which must not come out of
/// the blue.
#[cfg(target_os = "macos")]
fn needs_permission(path: &Path, home: &Path) -> bool {
    path.starts_with("/Volumes")
        || ["Desktop", "Documents", "Downloads", "Library"]
            .iter()
            .any(|folder| path.starts_with(home.join(folder)))
}

/// The picture's bytes, in a format browsers can show. `asked` is whether the user
/// chose to see it; without that, the error "ask" means there is one but reading it
/// would bring up a question from macOS.
#[cfg(target_os = "macos")]
pub fn read(app: &AppHandle, asked: bool) -> Result<Vec<u8>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::overlay::wallpaper());
    })
    .map_err(|e| e.to_string())?;
    let path: PathBuf = rx
        .recv()
        .map_err(|e| e.to_string())?
        .ok_or("no wallpaper picture")?;
    let home = std::env::var_os("HOME").map(PathBuf::from);
    if !asked && home.is_some_and(|home| needs_permission(&path, &home)) {
        return Err("ask".into());
    }
    // Wallpapers are often HEIC and far bigger than the preview. sips is part of macOS.
    let small = std::env::temp_dir().join(format!("float-notes-{}.jpg", std::process::id()));
    let done = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "jpeg", "-Z", "1800"])
        .arg(&path)
        .arg("--out")
        .arg(&small)
        .output()
        .map_err(|e| e.to_string())?;
    let bytes = read_file(&small);
    let _ = std::fs::remove_file(&small);
    if !done.status.success() {
        return Err(String::from_utf8_lossy(&done.stderr).into_owned());
    }
    bytes
}

#[cfg(windows)]
pub fn read(_app: &AppHandle, _asked: bool) -> Result<Vec<u8>, String> {
    // Windows keeps its own copy, already sized for the screen.
    let copy = std::env::var_os("APPDATA")
        .map(|dir| PathBuf::from(dir).join(r"Microsoft\Windows\Themes\TranscodedWallpaper"));
    read_file(&copy.ok_or("no wallpaper picture")?)
}

fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size == 0 || size > MOST_BYTES {
        return Err("no usable wallpaper picture".into());
    }
    std::fs::read(path).map_err(|e| e.to_string())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn asks_only_for_guarded_folders() {
        let home = Path::new("/Users/sam");
        assert!(needs_permission(
            Path::new("/Users/sam/Downloads/a.jpg"),
            home
        ));
        assert!(!needs_permission(
            Path::new("/Users/sam/Pictures/a.jpg"),
            home
        ));
        assert!(!needs_permission(
            Path::new("/System/Library/Desktop Pictures/a.heic"),
            home
        ));
    }
}
