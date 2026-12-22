#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(windows, target_os = "macos")))]
compile_error!("Float Notes only supports Windows and macOS");

#[cfg_attr(target_os = "macos", path = "overlay_macos.rs")]
mod overlay;
mod settings;

use serde::Serialize;
use settings::Settings;
use std::sync::{Mutex, MutexGuard};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

struct AppState {
    settings: Settings,
    theme: String,
}
type Shared = Mutex<AppState>;

#[derive(Serialize)]
struct Snapshot {
    settings: Settings,
    theme: String,
    monitors: Vec<overlay::MonitorInfo>,
    autostart: bool,
    version: String,
}

fn lock(state: &Shared) -> MutexGuard<'_, AppState> {
    state.lock().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
fn get_state(app: AppHandle, state: State<'_, Shared>) -> Snapshot {
    let s = lock(&state);
    Snapshot {
        settings: s.settings.clone(),
        theme: s.theme.clone(),
        monitors: overlay::monitors(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        version: app.package_info().version.to_string(),
    }
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, Shared>,
    settings: Settings,
) -> Result<(), String> {
    let mut s = lock(&state);
    let settings = settings.sanitized();
    let moved = s.settings.display != settings.display;
    s.settings = settings;
    if moved {
        overlay::set_display(&s.settings.display);
    }
    app.emit_to("main", "settings-changed", &s.settings)
        .map_err(|e| e.to_string())?;
    settings::save(&app, &s.settings, &s.theme)
}

#[tauri::command]
fn update_theme(app: AppHandle, state: State<'_, Shared>, theme: String) -> Result<(), String> {
    let mut s = lock(&state);
    s.theme = settings::sanitize_theme(&theme);
    settings::save(&app, &s.settings, &s.theme)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let auto = app.autolaunch();
    let result = if enabled {
        auto.enable()
    } else {
        auto.disable()
    };
    result.map_err(|e| e.to_string())?;
    auto.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn close_window(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

fn open_settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // Building a webview window inside an event handler can deadlock on
    // Windows, so do it from another thread.
    let app = app.clone();
    std::thread::spawn(move || {
        let built =
            WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
                .title("Float Notes - Settings")
                .inner_size(1040.0, 860.0)
                .min_inner_size(420.0, 400.0)
                .prevent_overflow()
                .center()
                .build();
        match built {
            Ok(w) => {
                let _ = w.set_focus();
            }
            Err(e) => eprintln!("could not open settings: {e}"),
        }
    });
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&settings, &quit])?;
    let mut tray = TrayIconBuilder::with_id("tray")
        .tooltip("Float Notes")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "settings" => open_settings(app),
            "quit" => app.exit(0),
            _ => {}
        });
    // Mac menu bar icons are a single-colour shape that macOS tints to suit.
    #[cfg(target_os = "macos")]
    {
        tray = tray
            .icon(tauri::include_image!("icons/tray-mac.png"))
            .icon_as_template(true);
    }
    #[cfg(windows)]
    if let Some(icon) = app.default_window_icon().cloned() {
        tray = tray.icon(icon);
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch just opens settings in the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            open_settings(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            get_state,
            update_settings,
            update_theme,
            set_autostart,
            close_window
        ])
        .on_window_event(|window, event| {
            if let (WindowEvent::CloseRequested { api, .. }, "main") = (event, window.label()) {
                api.prevent_close();
            }
        })
        .setup(|app| {
            // Live in the menu bar only: no Dock icon, not in Cmd+Tab.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let (settings, theme) = settings::load(app.handle());
            let display = settings.display.clone();
            app.manage::<Shared>(Mutex::new(AppState { settings, theme }));

            // Created here rather than in Tauri.toml so its page can't ask for
            // state before the line above has run.
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Float Notes")
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .resizable(false)
                    .skip_taskbar(true)
                    .focused(false)
                    .visible(false)
                    .disable_drag_drop_handler()
                    .build()?;
            #[cfg(windows)]
            {
                overlay::attach(window.hwnd()?, &display);
                window.show()?;
            }
            #[cfg(target_os = "macos")]
            overlay::attach(&window, &display)?;

            build_tray(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Float Notes")
        .run(|_app, _event| {
            // Opening the app again while it runs, from Finder or Spotlight.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                open_settings(_app);
            }
        });
}
