//! The small window that opens from the tray icon, with a box for writing a new
//! to-do. A real menu can't hold a text box on every system.

use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const LABEL: &str = "panel";
const WIDTH: f64 = 300.0;
/// How long another app may still come to the front after the panel has opened.
const SETTLE: Duration = Duration::from_millis(1500);
/// Between the panel and the icon or the edge of the screen.
const GAP: f64 = 6.0;

struct State {
    /// A new window waits for its page to say how tall it is before showing.
    waiting: bool,
    height: f64,
    opened: Option<Instant>,
    closed: Option<Instant>,
    /// Was it open when the mouse went down on the icon?
    pressed_open: bool,
}

static STATE: Mutex<State> = Mutex::new(State {
    waiting: false,
    height: 400.0,
    opened: None,
    closed: None,
    pressed_open: false,
});

fn state() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn log(what: &str) {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap();
    eprintln!("APP {:.3} {what}", t.as_secs_f64() % 1000.0);
}

fn is_open(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL)
        .is_some_and(|w| w.is_visible().unwrap_or(false))
}

/// Pressing the icon can take focus from the panel and so close it. Remember that
/// it was open, or letting go would open it again.
pub fn icon_pressed(app: &AppHandle) {
    let open = is_open(app);
    let mut s = state();
    let just_closed = s
        .closed
        .is_some_and(|at| at.elapsed() < Duration::from_millis(200));
    s.pressed_open = open || just_closed;
    log(&format!("down open={open} just_closed={just_closed}"));
}

pub fn icon_released(app: &AppHandle) {
    let was_open = std::mem::take(&mut state().pressed_open);
    log(&format!("up was_open={was_open}"));
    if was_open {
        close(app);
    } else {
        open(app);
    }
}

pub fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        show(&window);
        return;
    }
    state().waiting = true;
    // As for the settings window, never build one inside an event handler.
    let app = app.clone();
    std::thread::spawn(move || {
        let built = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("panel.html".into()))
            .title("Float Notes")
            .inner_size(WIDTH, 400.0)
            .decorations(false)
            .transparent(true)
            .resizable(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .visible(false)
            .build();
        log("built");
        if let Err(e) = built {
            eprintln!("could not open the menu: {e}");
        }
    });
}

fn show(window: &WebviewWindow) {
    state().opened = Some(Instant::now());
    log("show");
    place(window);
    #[cfg(target_os = "macos")]
    {
        crate::overlay::float_like_menu(window);
        // Undoes the hide() in `dismiss`.
        let _ = window.app_handle().show();
    }
    let _ = window.show();
    let _ = window.set_focus();
    log(&format!("shown visible={:?} focused={:?}", window.is_visible(), window.is_focused()));
    let _ = window.emit_to(LABEL, "panel-opened", ());
    keep_focus(window.app_handle().clone());
}

/// Another app that is just coming to the front can take the keyboard from a panel
/// that has only just opened, so ask for it again for a moment.
fn keep_focus(app: AppHandle) {
    if std::env::var("NOFIX").is_ok() { return; }
    std::thread::spawn(move || {
        let started = Instant::now();
        while started.elapsed() < SETTLE {
            std::thread::sleep(Duration::from_millis(100));
            let Some(window) = app.get_webview_window(LABEL) else {
                return;
            };
            if !window.is_visible().unwrap_or(false) {
                return;
            }
            if !window.is_focused().unwrap_or(true) {
                log("focus again");
                let _ = window.set_focus();
            }
        }
    });
}

/// Like a menu, the panel goes away when something else is clicked. Losing the
/// keyboard without a click just after opening isn't that: see `keep_focus`.
pub fn lost_focus(app: &AppHandle) {
    let settling = state().opened.is_some_and(|at| at.elapsed() < SETTLE);
    let clicked = crate::overlay::pointer().is_some_and(|p| p.pressed);
    log(&format!("lost focus settling={settling} clicked={clicked}"));
    if clicked || !settling || std::env::var("NOFIX").is_ok() {
        close(app);
    }
}

/// The page tells how tall its contents are, whenever that may have changed.
pub fn fit(window: &WebviewWindow, height: f64) {
    let show_now = {
        let mut s = state();
        s.height = height.clamp(100.0, 2000.0);
        std::mem::take(&mut s.waiting)
    };
    log(&format!("fit {height} show_now={show_now}"));
    if show_now {
        show(window);
    } else {
        place(window);
    }
}

pub fn close(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        if window.is_visible().unwrap_or(false) {
            state().closed = Some(Instant::now());
            log("close");
            let _ = window.hide();
        }
    }
}

/// Close, and give the keyboard back to the app that had it.
pub fn dismiss(app: &AppHandle) {
    close(app);
    #[cfg(target_os = "macos")]
    if app.get_webview_window("settings").is_none() {
        let _ = app.hide();
    }
}

/// Where to put something `size` big so that it touches an icon and stays on
/// screen. Rectangles are x, y, width, height in physical pixels.
fn beside_icon(icon: [f64; 4], area: [f64; 4], size: [f64; 2], gap: f64) -> [f64; 2] {
    let right = area[0] + area[2] - size[0] - gap;
    let x = (icon[0] + icon[2] / 2.0 - size[0] / 2.0)
        .min(right)
        .max(area[0] + gap);
    let icon_on_top = icon[1] + icon[3] / 2.0 < area[1] + area[3] / 2.0;
    let y = if icon_on_top {
        (icon[1] + icon[3]).max(area[1]) + gap
    } else {
        icon[1].min(area[1] + area[3]) - size[1] - gap
    };
    [x, y.max(area[1])]
}

fn place(window: &WebviewWindow) {
    let height = state().height;
    let _ = window.set_size(LogicalSize::new(WIDTH, height));
    let app = window.app_handle();
    let Some(Ok(Some(rect))) = app.tray_by_id("tray").map(|t| t.rect()) else {
        return;
    };
    let at = rect.position.to_physical::<f64>(1.0);
    let icon = rect.size.to_physical::<f64>(1.0);
    let middle = (at.x + icon.width / 2.0, at.y + icon.height / 2.0);
    let monitors = window.available_monitors().unwrap_or_default();
    let Some(monitor) = monitors.iter().find(|m| {
        let (p, s) = (m.position(), m.size());
        let inside = |v: f64, from: i32, len: u32| {
            v >= f64::from(from) && v < f64::from(from) + f64::from(len)
        };
        inside(middle.0, p.x, s.width) && inside(middle.1, p.y, s.height)
    }) else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let [x, y] = beside_icon(
        [at.x, at.y, icon.width, icon.height],
        [
            area.position.x.into(),
            area.position.y.into(),
            area.size.width.into(),
            area.size.height.into(),
        ],
        [WIDTH * scale, height * scale],
        GAP * scale,
    );
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_beside_the_icon_and_on_screen() {
        let size = [300.0, 400.0];
        // A Mac menu bar, with room and at the right-hand edge.
        let mac = [0.0, 25.0, 1920.0, 970.0];
        let at = |x| beside_icon([x, 0.0, 30.0, 24.0], mac, size, 6.0);
        assert_eq!(at(1000.0), [865.0, 31.0]);
        assert_eq!(at(1890.0), [1614.0, 31.0]);
        // A Windows taskbar along the bottom.
        let icon = [1700.0, 1045.0, 24.0, 30.0];
        let windows = [0.0, 0.0, 1920.0, 1040.0];
        assert_eq!(beside_icon(icon, windows, size, 6.0), [1562.0, 634.0]);
    }
}
