# Float Notes

A note that floats on your Windows desktop: above the wallpaper, behind every
window, and click-through. Right-click the tray icon for **Settings** and **Quit**.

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
| `settings.html`, `src/settings.ts` | The settings window |
| `public/fonts` | Fonts shipped in the app (`fonts/` holds the full originals) |

## Release

1. Set the version in `src-tauri/Tauri.toml`, `src-tauri/Cargo.toml` and `package.json`.
2. Run `npm run release`. It builds both installers and copies them, with
   checksums, to `releases/v<version>/`.
