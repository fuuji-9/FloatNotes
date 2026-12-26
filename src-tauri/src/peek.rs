//! Bringing the notes in front of every window for a moment, and putting them back.

use crate::{overlay, panel};
use std::{
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Letting go of the shortcut after this long ends the look; a tap keeps the notes up.
const HOLD: Duration = Duration::from_millis(400);

/// When the notes came to the front, while they are there.
static SINCE: Mutex<Option<Instant>> = Mutex::new(None);

fn since() -> MutexGuard<'static, Option<Instant>> {
    SINCE.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn on_shortcut(app: &AppHandle, state: ShortcutState) {
    let started = *since();
    match (state, started) {
        (ShortcutState::Pressed, None) => start(app),
        (ShortcutState::Pressed, Some(_)) => end(app),
        (ShortcutState::Released, Some(at)) if at.elapsed() >= HOLD => end(app),
        _ => {}
    }
}

pub fn start(app: &AppHandle) {
    if since().replace(Instant::now()).is_none() {
        overlay::set_front(true);
        let _ = app.emit_to("main", "peek", true);
        sync_escape(app);
    }
}

pub fn end(app: &AppHandle) {
    if since().take().is_some() {
        let _ = app.emit_to("main", "peek", false);
        overlay::set_front(false);
        sync_escape(app);
        // Clicking a note may have taken the keyboard.
        panel::give_back_keyboard(app);
    }
}

/// The notes never have the keyboard, so Escape is a system-wide shortcut while
/// they are in front. Shortcuts can't be changed from inside a shortcut's own
/// handler, which holds a lock on them, so this waits for it to finish.
fn sync_escape(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let on_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            let shortcuts = on_main.global_shortcut();
            let wanted = since().is_some();
            if wanted == shortcuts.is_registered("Escape") {
                return;
            }
            let result = if wanted {
                shortcuts.on_shortcut("Escape", |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        end(app);
                    }
                })
            } else {
                shortcuts.unregister("Escape")
            };
            if let Err(e) = result {
                eprintln!("could not change the Escape shortcut: {e}");
            }
        });
    });
}
