#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(windows, target_os = "macos")))]
compile_error!("Float Notes only supports Windows and macOS");

mod clicks;
mod fonts;
#[cfg_attr(target_os = "macos", path = "overlay_macos.rs")]
mod overlay;
mod panel;
mod peek;
mod settings;
mod wallpaper;

use serde::Serialize;
use settings::{Cleared, Doc, Keys};
use std::sync::{Mutex, MutexGuard};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// More notes than this and the tray menu gets unwieldy.
const TRAY_NOTES: usize = 10;

struct AppState {
    doc: Doc,
    /// What the settings window should show when it asks for state: a note id
    /// or "settings".
    target: Option<String>,
    /// Shortcuts another app already owns.
    taken_shortcuts: Vec<String>,
    /// What the tray menu was last built from, to avoid needless rebuilds.
    tray_key: String,
    /// The last clearing of ticked to-dos, for undoing it.
    cleared: Vec<Cleared>,
}
type Shared = Mutex<AppState>;

#[derive(Serialize)]
struct Screen {
    width: f64,
    height: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    doc: Doc,
    target: Option<String>,
    monitors: Vec<overlay::MonitorInfo>,
    /// Size of the overlay in CSS pixels, so the preview can match it.
    screen: Option<Screen>,
    taken_shortcuts: Vec<String>,
    autostart: bool,
    version: String,
    platform: &'static str,
}

fn lock(state: &Shared) -> MutexGuard<'_, AppState> {
    state.lock().unwrap_or_else(|e| e.into_inner())
}

fn overlay_size(app: &AppHandle) -> Option<Screen> {
    let window = app.get_webview_window("main")?;
    let scale = window.scale_factor().ok()?;
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    (size.width > 0.0 && size.height > 0.0).then_some(Screen {
        width: size.width,
        height: size.height,
    })
}

#[tauri::command]
fn get_state(app: AppHandle, window: WebviewWindow, state: State<'_, Shared>) -> Snapshot {
    let mut s = lock(&state);
    // The overlay asks for state too, and must not use up the target.
    let target = (window.label() == "settings")
        .then(|| s.target.take())
        .flatten();
    Snapshot {
        doc: s.doc.clone(),
        target,
        monitors: overlay::monitors(),
        screen: overlay_size(&app),
        taken_shortcuts: s.taken_shortcuts.clone(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
    }
}

/// Make `doc` the current document: update the overlay, tray and shortcuts, and
/// save it. Runs on the main thread, like everything that calls it.
fn apply(app: &AppHandle, doc: Doc) -> Result<(), String> {
    let doc = doc.sanitized();
    let (moved, shortcuts_changed) = {
        let state = app.state::<Shared>();
        let mut s = lock(&state);
        let changes = (
            s.doc.display != doc.display,
            (s.doc.shortcuts, &s.doc.keys) != (doc.shortcuts, &doc.keys),
        );
        s.doc = doc.clone();
        changes
    };
    if moved {
        overlay::set_display(&doc.display);
    }
    if shortcuts_changed {
        register_shortcuts(app, doc.shortcuts.then_some(&doc.keys));
    }
    if let Err(e) = refresh_tray(app) {
        eprintln!("could not update the tray menu: {e}");
    }
    let _ = app.emit_to(panel::LABEL, "doc-changed", &doc);
    let shown = app
        .emit_to("main", "overlay-update", &doc)
        .map_err(|e| e.to_string());
    settings::save(app, &doc).and(shown)
}

/// A change made outside the settings window, which then needs to hear about it.
fn change(app: &AppHandle, edit: impl FnOnce(&mut Doc)) {
    let mut doc = lock(&app.state::<Shared>()).doc.clone();
    edit(&mut doc);
    if let Err(e) = apply(app, doc) {
        eprintln!("could not save: {e}");
    }
    let doc = lock(&app.state::<Shared>()).doc.clone();
    let _ = app.emit_to("settings", "doc-changed", doc);
}

#[tauri::command]
fn save_doc(app: AppHandle, doc: Doc) -> Result<(), String> {
    apply(&app, doc)
}

/// Returns the new note's id. The window hears about the note itself through
/// "doc-changed", the same as when it is added from the tray.
#[tauri::command]
fn add_note(app: AppHandle) -> Result<String, String> {
    let mut added = Err(String::new());
    change(&app, |doc| added = doc.add_note());
    added
}

/// Returns the new list's id, like `add_note`.
#[tauri::command]
fn add_todo(app: AppHandle) -> Result<String, String> {
    let mut added = Err(String::new());
    change(&app, |doc| added = doc.add_todo());
    added
}

/// Tick or untick an item, for clicks on the desktop.
#[tauri::command]
fn set_task(app: AppHandle, id: String, line: usize, done: bool) {
    change(&app, |doc| doc.set_task(&id, line, done));
}

/// Add a to-do from the panel. Returns the name of the list it went into.
#[tauri::command]
fn add_task(app: AppHandle, list: Option<String>, text: String) -> Result<String, String> {
    let mut added = Err(String::new());
    change(&app, |doc| {
        added = doc.add_task(list.as_deref(), &text).map(|id| {
            let note = doc.notes.iter().find(|n| n.id == id);
            note.map(|n| n.title()).unwrap_or_default()
        });
    });
    added
}

/// Remove ticked to-dos from the notes of the current layout. Returns how many.
#[tauri::command]
fn clear_done(app: AppHandle) -> usize {
    let mut cleared = Vec::new();
    change(&app, |doc| cleared = doc.clear_done());
    let count = cleared.iter().map(|c| c.count).sum();
    lock(&app.state::<Shared>()).cleared = cleared;
    count
}

#[tauri::command]
fn undo_clear(app: AppHandle) {
    let cleared = std::mem::take(&mut lock(&app.state::<Shared>()).cleared);
    change(&app, |doc| doc.undo_clear(cleared));
}

/// Do what a tray menu item does, for the panel.
#[tauri::command]
fn tray_item(app: AppHandle, id: String) {
    if matches!(id.as_str(), "edit" | "new" | "new-todo" | "settings") {
        panel::close(&app);
    } else if id == "peek" {
        panel::dismiss(&app);
    }
    on_tray_item(&app, &id);
}

#[tauri::command]
fn fit_panel(window: WebviewWindow, height: f64) {
    panel::fit(&window, height);
}

#[tauri::command]
fn close_panel(app: AppHandle) {
    panel::dismiss(&app);
}

/// The overlay's page reports where its to-do items are.
#[tauri::command]
fn set_click_areas(areas: Vec<clicks::Area>) {
    clicks::set_areas(areas);
}

#[tauri::command]
fn list_fonts() -> Vec<fonts::Family> {
    fonts::installed()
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

fn toggle_hidden(app: &AppHandle) {
    change(app, |doc| doc.hidden = !doc.hidden);
}

/// Replace the shortcuts that work in any app, or with None, switch them off.
fn register_shortcuts(app: &AppHandle, keys: Option<&Keys>) {
    type Action = fn(&AppHandle, ShortcutState);
    fn on_press(state: ShortcutState, act: impl FnOnce()) {
        if state == ShortcutState::Pressed {
            act();
        }
    }
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    let mut taken = Vec::new();
    if let Some(keys) = keys {
        let actions: [(&String, Action); 4] = [
            (&keys.add, |app, s| on_press(s, || panel::toggle(app))),
            (&keys.peek, peek::on_shortcut),
            (&keys.edit, |app, s| {
                on_press(s, || open_settings(app, None))
            }),
            (&keys.toggle, |app, s| on_press(s, || toggle_hidden(app))),
        ];
        for (key, act) in actions {
            if key.is_empty() {
                continue;
            }
            let added = shortcuts.on_shortcut(key.as_str(), move |app, _, event| {
                act(app, event.state);
            });
            if let Err(e) = added {
                eprintln!("could not register {key}: {e}");
                taken.push(key.clone());
            }
        }
    }
    lock(&app.state::<Shared>()).taken_shortcuts = taken;
}

/// While the user is choosing a shortcut, the current ones must not go off.
#[tauri::command]
fn pause_shortcuts(app: AppHandle, paused: bool) {
    let (on, keys) = {
        let state = app.state::<Shared>();
        let s = lock(&state);
        (s.doc.shortcuts, s.doc.keys.clone())
    };
    register_shortcuts(&app, (on && !paused).then_some(&keys));
}

#[tauri::command]
fn end_peek(app: AppHandle) {
    peek::end(&app);
}

/// The overlay's page says what the date is, as it knows the local time.
#[tauri::command]
fn start_day(app: AppHandle, day: String) {
    if lock(&app.state::<Shared>()).doc.day != day {
        change(&app, |doc| doc.start_day(&day));
    }
}

/// The desktop picture, for the preview. See `wallpaper::read` for `asked`.
#[tauri::command(async)]
fn wallpaper(app: AppHandle, asked: bool) -> Result<tauri::ipc::Response, String> {
    wallpaper::read(&app, asked).map(tauri::ipc::Response::new)
}

/// Open the settings window, optionally at a note id or "settings".
fn open_settings(app: &AppHandle, target: Option<String>) {
    if let Some(w) = app.get_webview_window("settings") {
        if let Some(target) = target {
            let _ = app.emit_to("settings", "open-target", target);
        }
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    lock(&app.state::<Shared>()).target = target;
    // Building a webview window inside an event handler can deadlock on
    // Windows, so do it from another thread.
    let app = app.clone();
    std::thread::spawn(move || {
        let built =
            WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
                .title("Float Notes")
                .inner_size(1180.0, 800.0)
                .min_inner_size(860.0, 640.0)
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

fn tray_menu(app: &AppHandle, doc: &Doc) -> tauri::Result<Menu<tauri::Wry>> {
    fn hint<'a>(doc: &Doc, key: &'a str) -> Option<&'a str> {
        (doc.shortcuts && !key.is_empty()).then_some(key)
    }
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(
        app,
        "add-task",
        "Add a to-do",
        true,
        hint(doc, &doc.keys.add),
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "clear-done",
        "Clear checked to-dos",
        doc.notes.iter().any(|n| n.has_done()),
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "edit",
        "Edit notes",
        true,
        hint(doc, &doc.keys.edit),
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "new",
        "New note",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "new-todo",
        "New to-do list",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "peek",
        "Bring to front",
        true,
        hint(doc, &doc.keys.peek),
    )?)?;
    menu.append(&CheckMenuItem::with_id(
        app,
        "toggle",
        "Show on desktop",
        true,
        !doc.hidden,
        hint(doc, &doc.keys.toggle),
    )?)?;
    if doc.layouts.len() > 1 {
        let layouts = Submenu::new(app, "Layout", true)?;
        for layout in &doc.layouts {
            layouts.append(&CheckMenuItem::with_id(
                app,
                format!("layout:{}", layout.id),
                layout.name.replace('&', "&&"),
                true,
                layout.id == doc.layout,
                None::<&str>,
            )?)?;
        }
        menu.append(&layouts)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    // One note doesn't need a list: "Show on desktop" does the same job.
    if doc.notes.len() > 1 {
        for note in doc.notes.iter().take(TRAY_NOTES) {
            menu.append(&CheckMenuItem::with_id(
                app,
                format!("note:{}", note.id),
                // A single & would underline the next letter instead of showing.
                note.title().replace('&', "&&"),
                !doc.hidden,
                note.visible,
                None::<&str>,
            )?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "settings",
        "Settings",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        "Quit Float Notes",
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

fn refresh_tray(app: &AppHandle) -> tauri::Result<()> {
    let doc = {
        let state = app.state::<Shared>();
        let mut s = lock(&state);
        let notes: Vec<_> = s
            .doc
            .notes
            .iter()
            .map(|n| (&n.id, n.title(), n.visible, n.has_done()))
            .collect();
        let layouts: Vec<_> = s.doc.layouts.iter().map(|l| (&l.id, &l.name)).collect();
        let key = format!(
            "{:?}{:?}{:?}{:?}{:?}{:?}",
            s.doc.hidden, s.doc.shortcuts, s.doc.keys, s.doc.layout, layouts, notes
        );
        if key == s.tray_key {
            return Ok(());
        }
        s.tray_key = key;
        s.doc.clone()
    };
    if let Some(tray) = app.tray_by_id("tray") {
        tray.set_menu(Some(tray_menu(app, &doc)?))?;
    }
    Ok(())
}

fn on_tray_item(app: &AppHandle, id: &str) {
    match id {
        "add-task" => panel::open(app),
        "clear-done" => {
            clear_done(app.clone());
        }
        "edit" => open_settings(app, None),
        "new" => {
            let mut added = Err(String::new());
            change(app, |doc| added = doc.add_note());
            open_settings(app, added.ok());
        }
        "new-todo" => {
            let mut added = Err(String::new());
            change(app, |doc| added = doc.add_todo());
            open_settings(app, added.ok());
        }
        "toggle" => toggle_hidden(app),
        "peek" => peek::start(app),
        "settings" => open_settings(app, Some("settings".into())),
        "quit" => app.exit(0),
        _ => {
            if let Some(id) = id.strip_prefix("layout:") {
                // Clicking the current one unticks it, so always redraw the menu.
                lock(&app.state::<Shared>()).tray_key.clear();
                change(app, |doc| {
                    doc.switch_layout(id);
                    doc.hidden = false;
                });
            } else if let Some(id) = id.strip_prefix("note:") {
                change(app, |doc| {
                    if let Some(note) = doc.notes.iter_mut().find(|n| n.id == id) {
                        note.visible = !note.visible;
                    }
                });
            }
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id("tray")
        .tooltip("Float Notes")
        // A click opens the panel on a Mac, where a menu is expected, and the app
        // on Windows. A right-click opens the menu on both.
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            match button_state {
                MouseButtonState::Down => panel::icon_pressed(app),
                MouseButtonState::Up if cfg!(target_os = "macos") => panel::icon_released(app),
                MouseButtonState::Up => open_settings(app, None),
            }
        })
        .on_menu_event(|app, event| on_tray_item(app, event.id().as_ref()));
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
    refresh_tray(app)
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch just opens the window of the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            open_settings(app, None)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            get_state,
            save_doc,
            add_note,
            add_todo,
            set_task,
            set_click_areas,
            add_task,
            clear_done,
            undo_clear,
            tray_item,
            fit_panel,
            close_panel,
            pause_shortcuts,
            end_peek,
            start_day,
            wallpaper,
            list_fonts,
            set_autostart,
            close_window
        ])
        .on_window_event(|window, event| match (event, window.label()) {
            (WindowEvent::CloseRequested { api, .. }, "main") => api.prevent_close(),
            (WindowEvent::Focused(false), panel::LABEL) => panel::lost_focus(window.app_handle()),
            // It may have closed while a shortcut was being chosen.
            (WindowEvent::Destroyed, "settings") => {
                pause_shortcuts(window.app_handle().clone(), false)
            }
            _ => {}
        })
        .setup(|app| {
            // Live in the menu bar only: no Dock icon, not in Cmd+Tab.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let (doc, first_run) = settings::load(app.handle());
            let display = doc.display.clone();
            let keys = doc.shortcuts.then(|| doc.keys.clone());
            app.manage::<Shared>(Mutex::new(AppState {
                doc,
                target: None,
                taken_shortcuts: Vec::new(),
                tray_key: String::new(),
                cleared: Vec::new(),
            }));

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
                    // One click ticks a to-do item, and typing carries on
                    // in whichever app had the keyboard.
                    .focusable(false)
                    .accept_first_mouse(true)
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
            register_shortcuts(app.handle(), keys.as_ref());
            // The tray icon is easy to miss, so show newcomers where notes are made.
            if first_run {
                open_settings(app.handle(), None);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Float Notes")
        .run(|_app, _event| {
            // Opening the app again while it runs, from Finder or Spotlight.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                open_settings(_app, None);
            }
        });
}
