# App icon

The note text, floating over a wallpaper: the "f" from the original
`src-tauri/icons/icon.svg` lettering, hovering above the hills at dusk.

These SVGs are the masters. The files the app ships are in `src-tauri/icons`.

| Master | Used for |
| --- | --- |
| `windows.svg` | Windows, 71 px and up |
| `windows-small.svg` | Windows, 30 to 64 px: heavier letter, one hill, no shadow |
| `windows-16.svg` | Windows, 16 to 24 px (tray, title bar): heavier again |
| `macos.svg` | `icon.icns`, 128 px and up, on Apple's 824/1024 grid |
| `macos-small.svg` | `icon.icns`, 32 and 64 px |
| `macos-menubar.svg` | `tray-mac.png`, a 44 px black template image |

Don't regenerate with `tauri icon`: it scales one image to every size, which
loses the small versions and the macOS margin. In `icon.ico`, keep the 32 px
layer first, because Tauri uses the first layer for the window and tray.
