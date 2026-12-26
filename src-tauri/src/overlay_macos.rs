//! AppKit behaviour for the overlay window: the macOS twin of overlay.rs.
//!
//! The overlay must cover one screen's work area (no menu bar or Dock), sit just
//! above the wallpaper and its icons, stay put through Mission Control and Show
//! Desktop, appear on every Space, never take focus and only take the clicks that
//! clicks.rs asks for. A
//! window level gives us the stacking for free, so all that's left to watch for
//! is the screens changing.

use crate::clicks::Pointer;
use block2::RcBlock;
use objc2::{rc::Retained, MainThreadMarker};
use objc2_app_kit::{
    NSApplicationDidChangeScreenParametersNotification, NSScreen, NSWindow,
    NSWindowCollectionBehavior, NSWorkspace, NSWorkspaceActiveSpaceDidChangeNotification,
};
use objc2_core_foundation::{CFRetained, CGRect, CFUUID};
use objc2_core_graphics::{
    CGEvent, CGEventSource, CGEventSourceStateID, CGMouseButton, CGWindowLevelForKey,
    CGWindowLevelKey,
};
use objc2_foundation::{ns_string, NSNotification, NSNumber, NSRect};
use serde::Serialize;
use std::{
    cell::RefCell,
    ptr::NonNull,
    sync::{Mutex, MutexGuard, OnceLock},
};
use tauri::{AppHandle, Manager, WebviewWindow};

static APP: OnceLock<AppHandle> = OnceLock::new();
static DISPLAY: Mutex<String> = Mutex::new(String::new());
/// Last known screens, for callers that aren't on the main thread.
static MONITORS: Mutex<Vec<MonitorInfo>> = Mutex::new(Vec::new());

/// Where the overlay is, counting down from the top left of the primary screen as
/// the pointer's position does.
static BOUNDS: Mutex<Option<CGRect>> = Mutex::new(None);

thread_local! {
    /// Only ever set on the main thread, which owns the window.
    static OVERLAY: RefCell<Option<Retained<NSWindow>>> = const { RefCell::new(None) };
}

// ColorSync has always shipped inside ApplicationServices.
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> *mut CFUUID;
}

#[derive(Clone, Debug, Serialize)]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub primary: bool,
    pub width: i32,
    pub height: i32,
    /// In AppKit coordinates: origin at the bottom left of the primary screen.
    #[serde(skip)]
    work: NSRect,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// An id that survives restarts and re-plugging, which display numbers don't.
fn stable_id(screen: &NSScreen) -> Option<String> {
    let number = screen
        .deviceDescription()
        .objectForKey(ns_string!("NSScreenNumber"))?
        .downcast::<NSNumber>()
        .ok()?
        .unsignedIntValue();
    // SAFETY: follows the Create rule, so we own the result; it is null for an
    // unknown display.
    let uuid = unsafe {
        let raw = NonNull::new(CGDisplayCreateUUIDFromDisplayID(number))?;
        CFRetained::from_raw(raw)
    };
    Some(CFUUID::new_string(None, Some(&uuid))?.to_string())
}

fn query(mtm: MainThreadMarker) -> Vec<MonitorInfo> {
    NSScreen::screens(mtm)
        .iter()
        .enumerate()
        .map(|(i, screen)| {
            let name = unsafe { screen.localizedName() }.to_string();
            let size = screen.frame().size;
            MonitorInfo {
                id: stable_id(&screen).unwrap_or_else(|| name.clone()),
                name,
                // AppKit documents the first screen as the one with the menu bar.
                primary: i == 0,
                width: size.width as i32,
                height: size.height as i32,
                work: screen.visibleFrame(),
            }
        })
        .collect()
}

/// All connected monitors, primary first.
pub fn monitors() -> Vec<MonitorInfo> {
    if let Some(mtm) = MainThreadMarker::new() {
        *lock(&MONITORS) = query(mtm);
    }
    lock(&MONITORS).clone()
}

/// Pick the wanted monitor, falling back to the primary if it isn't connected.
fn pick<'a>(list: &'a [MonitorInfo], wanted: &str) -> Option<&'a MonitorInfo> {
    let found = match wanted {
        "primary" => None,
        "secondary" => list.iter().find(|m| !m.primary),
        id => list.iter().find(|m| m.id == id),
    };
    found
        .or_else(|| list.iter().find(|m| m.primary))
        .or_else(|| list.first())
}

/// Choose which display the overlay lives on. Safe to call from any thread.
pub fn set_display(display: &str) {
    *lock(&DISPLAY) = display.to_string();
    if let Some(app) = APP.get() {
        let _ = app.run_on_main_thread(place);
    }
}

/// Where the pointer is on the overlay. Safe to call from any thread.
pub fn pointer() -> Option<Pointer> {
    let r = (*lock(&BOUNDS))?;
    // An empty event carries the pointer's current position.
    let event = unsafe { CGEvent::new(None) }?;
    let at = unsafe { CGEvent::location(Some(&event)) };
    let down = |button| unsafe {
        CGEventSource::button_state(CGEventSourceStateID::CombinedSessionState, button)
    };
    Some(Pointer {
        x: (at.x - r.origin.x) / r.size.width.max(1.0),
        y: (at.y - r.origin.y) / r.size.height.max(1.0),
        pressed: down(CGMouseButton::Left) || down(CGMouseButton::Right),
    })
}

/// Take clicks, or let them through. Safe to call from any thread.
pub fn set_clickable(clickable: bool) {
    if let Some(app) = APP.get() {
        let _ = app.run_on_main_thread(move || {
            OVERLAY.with_borrow(|overlay| {
                if let Some(ns) = overlay {
                    ns.setIgnoresMouseEvents(!clickable);
                }
            });
        });
    }
}

/// The picture on the overlay's screen. Must be called on the main thread.
pub fn wallpaper() -> Option<std::path::PathBuf> {
    let mtm = MainThreadMarker::new()?;
    let wanted = pick(&monitors(), &lock(&DISPLAY))?.work;
    let screens = NSScreen::screens(mtm);
    let screen = screens.iter().find(|s| s.visibleFrame() == wanted)?;
    let path = unsafe {
        NSWorkspace::sharedWorkspace()
            .desktopImageURLForScreen(&screen)?
            .path()?
    };
    Some(path.to_string().into())
}

/// Lift the notes above every window, or put them back on the desktop. Safe to call
/// from any thread.
pub fn set_front(front: bool) {
    if let Some(app) = APP.get() {
        let _ = app.run_on_main_thread(move || {
            OVERLAY.with_borrow(|overlay| {
                if let Some(ns) = overlay {
                    set_layer(ns, front);
                    if front {
                        unsafe { ns.orderFrontRegardless() };
                    }
                }
            });
        });
    }
}

fn set_layer(ns: &NSWindow, front: bool) {
    let level = |key| unsafe { CGWindowLevelForKey(key) } as isize;
    // Over an app that fills the screen when in front, and otherwise staying put
    // through Mission Control and Show Desktop.
    let (level, extra) = if front {
        (
            level(CGWindowLevelKey::PopUpMenuWindowLevelKey) - 1,
            NSWindowCollectionBehavior::FullScreenAuxiliary,
        )
    } else {
        (
            level(CGWindowLevelKey::DesktopIconWindowLevelKey) + 1,
            NSWindowCollectionBehavior::Stationary,
        )
    };
    ns.setLevel(level);
    unsafe {
        ns.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::IgnoresCycle
                | extra,
        );
    }
}

/// Take over the window and show it. Must be called on the main thread.
pub fn attach(window: &WebviewWindow, display: &str) -> tauri::Result<()> {
    let _ = APP.set(window.app_handle().clone());
    *lock(&DISPLAY) = display.to_string();

    let ptr = window.ns_window()?.cast::<NSWindow>();
    // SAFETY: Tauri hands out a live NSWindow, and we are on the main thread.
    let Some(ns) = (unsafe { Retained::retain(ptr) }) else {
        return Ok(());
    };
    set_layer(&ns, false);
    ns.setIgnoresMouseEvents(true);
    // Cmd+H in the settings window must not take the note with it.
    unsafe { ns.setCanHide(false) };
    OVERLAY.set(Some(ns.clone()));
    place();
    watch_screens();
    // Unlike Tauri's show(), this never makes the window key.
    unsafe { ns.orderFrontRegardless() };
    Ok(())
}

/// Have a window open over whatever is on screen, like a menu: on any Space, and
/// over an app that fills the screen. Must be called on the main thread.
pub fn float_like_menu(window: &WebviewWindow) {
    let Ok(ptr) = window.ns_window() else { return };
    // SAFETY: Tauri hands out a live NSWindow, and we are on the main thread.
    let Some(ns) = (unsafe { Retained::retain(ptr.cast::<NSWindow>()) }) else {
        return;
    };
    let menus = unsafe { CGWindowLevelForKey(CGWindowLevelKey::PopUpMenuWindowLevelKey) };
    ns.setLevel(menus as isize);
    unsafe {
        ns.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
    }
}

fn place() {
    let list = monitors();
    let Some(work) = pick(&list, &lock(&DISPLAY)).map(|m| m.work) else {
        return;
    };
    if let Some(primary) = MainThreadMarker::new().and_then(|m| NSScreen::screens(m).firstObject())
    {
        let mut r = work;
        r.origin.y = primary.frame().size.height - (work.origin.y + work.size.height);
        *lock(&BOUNDS) = Some(r);
    }
    OVERLAY.with_borrow(|overlay| {
        if let Some(ns) = overlay {
            if ns.frame() != work {
                ns.setFrame_display(work, true);
            }
        }
    });
}

/// Re-fit when screens, resolution or the Dock change. Switching Space re-checks
/// too, in case the Dock moved without a notification.
fn watch_screens() {
    let refit = RcBlock::new(|_: NonNull<NSNotification>| place());
    unsafe {
        let app = objc2_foundation::NSNotificationCenter::defaultCenter();
        let workspace = NSWorkspace::sharedWorkspace().notificationCenter();
        for (center, name) in [
            (app, NSApplicationDidChangeScreenParametersNotification),
            (workspace, NSWorkspaceActiveSpaceDidChangeNotification),
        ] {
            let token =
                center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &refit);
            // We watch for as long as the app runs.
            std::mem::forget(token);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mon(id: &str, primary: bool) -> MonitorInfo {
        MonitorInfo {
            id: id.into(),
            name: id.into(),
            primary,
            width: 1,
            height: 1,
            work: NSRect::ZERO,
        }
    }

    #[test]
    fn picks_monitor_with_fallback() {
        let two = [mon("A", true), mon("B", false)];
        assert_eq!(pick(&two, "primary").unwrap().id, "A");
        assert_eq!(pick(&two, "secondary").unwrap().id, "B");
        assert_eq!(pick(&two, "B").unwrap().id, "B");
        assert_eq!(pick(&two, "unplugged").unwrap().id, "A");
        // Settings copied over from a Windows PC.
        assert_eq!(pick(&two, r"\\.\DISPLAY2").unwrap().id, "A");
        assert!(pick(&[], "primary").is_none());
    }
}
