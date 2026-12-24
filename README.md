# Float Notes

Notes that float on your Windows or Mac desktop: above the wallpaper, behind every
window, and click-through. To-do items are the exception: click one on the desktop
to tick it.

Click the tray icon to open the editor. Write a note, pick a look, and drag it to
where you want it in the preview. Changes save as you make them, and Undo takes
them back. Right-click the tray icon to add a note, show or hide notes, open
**Settings** or quit.

**New to-do list** adds a note with checkboxes. Enter starts the next item, and
**Add checkboxes** turns any note into a list. Typing `[] ` makes a box too.

A layout is a complete set of notes with its own text, styles and positions. Keep
as many as you like, switch between them in the editor or the tray menu, and start
new ones from the built-in layouts. The font picker offers the fonts that come
with the app and every font installed on the computer.

| Shortcut | What it does |
| --- | --- |
| Ctrl+Alt+N | Open Float Notes from any app |
| Ctrl+Alt+H | Show or hide your notes from any app |
| Ctrl+N, Ctrl+Z, Ctrl+Shift+Z, Ctrl+W | New note, undo, redo and close, in the editor |

The first two can be turned off in Settings.

On a Mac the icon is in the menu bar. Click it to write a to-do (Enter adds it),
clear checked to-dos, or do anything the tray menu does. The
shortcuts use Control+Option for the first two and Command for the rest.

## Install

### Windows

Use `releases/v<version>/FloatNotes_v<version>_Setup.exe`. It installs for the
current user and needs no admin rights. The `.msi` is a per-machine alternative
for managed PCs. Install one or the other, not both.

The installers aren't code-signed, so SmartScreen may warn on first run.

Settings are kept in `%APPDATA%\com.fuuji9.textwidget\.widget-settings.json`.

### macOS

Needs macOS 14.5 or later, on Apple silicon or Intel. Open
`releases/v<version>/FloatNotes_v<version>.dmg` and drag Float Notes to
Applications. It lives in the menu bar and has no Dock icon.

The app isn't notarized, so macOS blocks the first launch. Try to open it once,
then go to System Settings > Privacy & Security and choose **Open Anyway**.

Settings are kept in
`~/Library/Application Support/com.fuuji9.textwidget/.widget-settings.json`.

## Develop

Needs Node 20+ and Rust (stable). On Windows, use the MSVC toolchain with the
Visual Studio C++ Build Tools. On a Mac, run `xcode-select --install`.

```powershell
npm ci
npm run tauri dev
```

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

| Where | What |
| --- | --- |
| `src-tauri/src/main.rs` | App setup, tray, commands used by the pages |
| `src-tauri/src/overlay.rs` | Overlay geometry, stacking, click-through (Win32) |
| `src-tauri/src/overlay_macos.rs` | The same for macOS (AppKit) |
| `src-tauri/src/settings.rs` | Settings model, defaults, limits, load/save |
| `index.html`, `src/main.ts` | The overlay |
| `settings.html`, `src/settings.ts` | The editor and settings window |
| `src/render.ts`, `src/notes.css` | How notes are drawn, shared by the overlay and the preview |
| `src/layouts.ts` | The built-in layouts |
| `src-tauri/src/fonts.rs` | Lists the installed fonts (Win32, AppKit) |
| `src/config.ts` | Types, fonts, looks and colours |
| `public/fonts` | Fonts shipped in the app (`fonts/` holds the full originals) |

## Release

1. Set the version in `src-tauri/Tauri.toml`, `src-tauri/Cargo.toml` and `package.json`.
2. On Windows, run `npm run release`. It builds both installers and copies them,
   with checksums, to `releases/v<version>/`.
3. On a Mac, run `rustup target add aarch64-apple-darwin x86_64-apple-darwin`
   once, then `npm run release:mac`. It builds one disk image for both kinds of
   Mac. CI builds the same image on every pull request (`FloatNotes-macos`).
