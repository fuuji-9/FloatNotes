# Float Notes

Notes that float on your Windows desktop: above the wallpaper, behind every
window, and click-through.

Click the tray icon to open the editor. Write a note, pick a look, and drag it to
where you want it in the preview. Changes save as you make them, and Undo takes
them back. Right-click the tray icon to add a note, show or hide notes, open
**Settings** or quit.

| Shortcut | What it does |
| --- | --- |
| Ctrl+Alt+N | Open Float Notes from any app |
| Ctrl+Alt+H | Show or hide your notes from any app |
| Ctrl+N, Ctrl+Z, Ctrl+Shift+Z, Ctrl+W | New note, undo, redo and close, in the editor |

The first two can be turned off in Settings.

## Install

Use `releases/v<version>/FloatNotes_v<version>_Setup.exe`. It installs for the
current user and needs no admin rights. The `.msi` is a per-machine alternative
for managed PCs. Install one or the other, not both.

The installers aren't code-signed, so SmartScreen may warn on first run.

Settings are kept in `%APPDATA%\com.fuuji9.textwidget\.widget-settings.json`.

## Develop

Needs Node 20+, Rust (stable, MSVC) and the Visual Studio C++ Build Tools.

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
| `src-tauri/src/settings.rs` | Settings model, defaults, limits, load/save |
| `index.html`, `src/main.ts` | The overlay |
| `settings.html`, `src/settings.ts` | The editor and settings window |
| `src/render.ts`, `src/notes.css` | How notes are drawn, shared by the overlay and the preview |
| `src/config.ts` | Types, fonts, looks and colours |
| `public/fonts` | Fonts shipped in the app (`fonts/` holds the full originals) |

## Release

1. Set the version in `src-tauri/Tauri.toml`, `src-tauri/Cargo.toml` and `package.json`.
2. Run `npm run release`. It builds both installers and copies them, with
   checksums, to `releases/v<version>/`.
