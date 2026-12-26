//! Win32 behaviour for the overlay window.
//!
//! The overlay must cover one monitor's work area, stay behind every normal
//! window, survive Show Desktop (Win+D), never take focus and only take the clicks
//! that clicks.rs asks for.
//! tao rewrites styles and geometry behind our back (DPI changes in particular),
//! so instead of setting these once we subclass the window and enforce them on
//! every change.

use crate::clicks::Pointer;
use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering},
    Mutex,
};
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        Graphics::Gdi::{
            EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
        },
        UI::{
            Accessibility::{SetWinEventHook, HWINEVENTHOOK},
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            Shell::{DefSubclassProc, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    },
};

const SUBCLASS_ID: usize = 1;
const MSG_PLACE: u32 = WM_APP + 0x4F1;
const MSG_CLICKABLE: u32 = WM_APP + 0x4F2;
const TIMER_PLACE: usize = 0xF10A;
const TIMER_ZORDER: usize = 0xF10B;
const IS_PRIMARY: u32 = 1; // MONITORINFOF_PRIMARY

static OVERLAY: AtomicIsize = AtomicIsize::new(0);
/// True while Show Desktop has lifted the wallpaper above everything.
static RAISED: AtomicBool = AtomicBool::new(false);
/// True while the notes have been brought in front of every window.
static FRONT: AtomicBool = AtomicBool::new(false);
/// True while the pointer is over something in the overlay that can be clicked.
static CLICKABLE: AtomicBool = AtomicBool::new(false);
/// Remaining follow-up checks after a focus change.
static CHECKS: AtomicU32 = AtomicU32::new(0);
static DISPLAY: Mutex<String> = Mutex::new(String::new());
static BOUNDS: Mutex<Option<RECT>> = Mutex::new(None);

#[derive(Clone, Debug, Serialize)]
pub struct MonitorInfo {
    pub id: String,
    pub primary: bool,
    pub width: i32,
    pub height: i32,
    #[serde(skip)]
    work: RECT,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn overlay() -> Option<HWND> {
    match OVERLAY.load(Ordering::Relaxed) {
        0 => None,
        h => Some(HWND(h as *mut _)),
    }
}

/// All connected monitors, primary first.
pub fn monitors() -> Vec<MonitorInfo> {
    unsafe extern "system" fn each(hm: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<MonitorInfo>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        let ptr = &mut info as *mut MONITORINFOEXW as *mut MONITORINFO;
        if GetMonitorInfoW(hm, ptr).as_bool() {
            let name = info.szDevice;
            let end = name.iter().position(|&c| c == 0).unwrap_or(name.len());
            let full = info.monitorInfo.rcMonitor;
            list.push(MonitorInfo {
                id: String::from_utf16_lossy(&name[..end]),
                primary: info.monitorInfo.dwFlags & IS_PRIMARY != 0,
                width: full.right - full.left,
                height: full.bottom - full.top,
                work: info.monitorInfo.rcWork,
            });
        }
        true.into()
    }
    let mut list: Vec<MonitorInfo> = Vec::new();
    unsafe {
        let data = LPARAM(&mut list as *mut _ as isize);
        let _ = EnumDisplayMonitors(None, None, Some(each), data);
    }
    list.sort_by_key(|m| !m.primary);
    list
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
    if let Some(hwnd) = overlay() {
        unsafe {
            let _ = PostMessageW(Some(hwnd), MSG_PLACE, WPARAM(0), LPARAM(0));
        }
    }
}

/// Where the pointer is on the overlay. Safe to call from any thread.
pub fn pointer() -> Option<Pointer> {
    let r = (*lock(&BOUNDS))?;
    let mut at = POINT::default();
    unsafe { GetCursorPos(&mut at) }.ok()?;
    let down = |key: i32| unsafe { GetAsyncKeyState(key) } < 0;
    Some(Pointer {
        x: f64::from(at.x - r.left) / f64::from((r.right - r.left).max(1)),
        y: f64::from(at.y - r.top) / f64::from((r.bottom - r.top).max(1)),
        pressed: down(VK_LBUTTON.0.into()) || down(VK_RBUTTON.0.into()),
    })
}

/// Take clicks, or let them through. Safe to call from any thread.
pub fn set_clickable(clickable: bool) {
    CLICKABLE.store(clickable, Ordering::Relaxed);
    if let Some(hwnd) = overlay() {
        unsafe {
            let _ = PostMessageW(Some(hwnd), MSG_CLICKABLE, WPARAM(0), LPARAM(0));
        }
    }
}

/// Lift the notes above every window, or put them back on the desktop. Safe to call
/// from any thread.
pub fn set_front(front: bool) {
    FRONT.store(front, Ordering::Relaxed);
    if let Some(hwnd) = overlay() {
        unsafe {
            let _ = PostMessageW(Some(hwnd), MSG_PLACE, WPARAM(0), LPARAM(0));
        }
    }
}

/// Any write to the style passes through WM_STYLECHANGING, which applies ours.
fn refresh_style(hwnd: HWND) {
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex);
    }
}

/// Take over the window. Must be called on the main (window-owning) thread.
pub fn attach(hwnd: HWND, display: &str) {
    *lock(&DISPLAY) = display.to_string();
    OVERLAY.store(hwnd.0 as isize, Ordering::Relaxed);
    unsafe {
        let _ = SetWindowSubclass(hwnd, Some(subclass), SUBCLASS_ID, 0);
        refresh_style(hwnd);
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(on_foreground),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );
    }
    place(hwnd);
}

fn enforced_ex_style(ex: u32, clickable: bool) -> u32 {
    let on = WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
    let ignore = WS_EX_LAYERED | WS_EX_TRANSPARENT;
    let ex = (ex | on.0) & !WS_EX_APPWINDOW.0;
    // Together these let clicks fall through. Tao also sets and clears them as one.
    if clickable {
        ex & !ignore.0
    } else {
        ex | ignore.0
    }
}

fn place(hwnd: HWND) {
    let list = monitors();
    let Some(r) = pick(&list, &lock(&DISPLAY)).map(|m| m.work) else {
        return;
    };
    *lock(&BOUNDS) = Some(r);
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            None,
            r.left,
            r.top,
            r.right - r.left,
            r.bottom - r.top,
            SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
    sync_zorder(hwnd);
}

fn class_of(hwnd: HWND) -> String {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

fn is_desktop(class: &str) -> bool {
    matches!(class, "Progman" | "WorkerW")
}

fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked = 0u32;
    let size = std::mem::size_of::<u32>() as u32;
    let out = &mut cloaked as *mut u32 as *mut _;
    unsafe { DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out, size) }.is_ok() && cloaked != 0
}

/// Is Show Desktop active? Normally the wallpaper is the last visible window;
/// Show Desktop lifts it above the (possibly minimized) app windows. Focus is no
/// help here: it can be on the wallpaper, the taskbar, or nothing at all.
fn desktop_is_lifted() -> bool {
    let mut seen_desktop = false;
    let mut current = unsafe { GetTopWindow(None) };
    // Bounded: windows can be restacked while we walk.
    for _ in 0..5000 {
        let Ok(hwnd) = current else { return false };
        if hwnd.is_invalid() {
            return false;
        }
        if Some(hwnd) != overlay() && unsafe { IsWindowVisible(hwnd) }.as_bool() {
            if is_desktop(&class_of(hwnd)) {
                seen_desktop = true;
            } else if seen_desktop && !is_cloaked(hwnd) {
                return true;
            }
        }
        current = unsafe { GetWindow(hwnd, GW_HWNDNEXT) };
    }
    false
}

fn wanted_layer() -> HWND {
    // Show Desktop puts the wallpaper above all non-topmost windows.
    if RAISED.load(Ordering::Relaxed) || FRONT.load(Ordering::Relaxed) {
        HWND_TOPMOST
    } else {
        HWND_BOTTOM
    }
}

/// Sit at the bottom of the stack, except during Show Desktop, when the
/// wallpaper itself is lifted and we have to be lifted with it.
fn sync_zorder(hwnd: HWND) {
    RAISED.store(desktop_is_lifted(), Ordering::Relaxed);
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            Some(wanted_layer()),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}

unsafe extern "system" fn on_foreground(
    _: HWINEVENTHOOK,
    _: u32,
    _: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    if let Some(hwnd) = overlay() {
        sync_zorder(hwnd);
        // The shell keeps restacking for a moment after focus moves.
        CHECKS.store(8, Ordering::Relaxed);
        SetTimer(Some(hwnd), TIMER_ZORDER, 250, None);
    }
}

unsafe extern "system" fn subclass(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    match msg {
        WM_WINDOWPOSCHANGING => {
            let pos = &mut *(lp.0 as *mut WINDOWPOS);
            if let Some(r) = *lock(&BOUNDS) {
                if !pos.flags.contains(SWP_NOMOVE) {
                    pos.x = r.left;
                    pos.y = r.top;
                }
                if !pos.flags.contains(SWP_NOSIZE) {
                    pos.cx = r.right - r.left;
                    pos.cy = r.bottom - r.top;
                }
            }
            if !pos.flags.contains(SWP_NOZORDER) {
                pos.hwndInsertAfter = wanted_layer();
            }
        }
        WM_STYLECHANGING if wp.0 as i32 == GWL_EXSTYLE.0 => {
            let style = &mut *(lp.0 as *mut STYLESTRUCT);
            style.styleNew = enforced_ex_style(style.styleNew, CLICKABLE.load(Ordering::Relaxed));
        }
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_SYSCOMMAND if matches!((wp.0 & 0xFFF0) as u32, SC_MINIMIZE | SC_CLOSE) => {
            return LRESULT(0)
        }
        MSG_PLACE => {
            place(hwnd);
            return LRESULT(0);
        }
        MSG_CLICKABLE => {
            refresh_style(hwnd);
            return LRESULT(0);
        }
        WM_TIMER if wp.0 == TIMER_PLACE => {
            let _ = KillTimer(Some(hwnd), TIMER_PLACE);
            place(hwnd);
            return LRESULT(0);
        }
        WM_TIMER if wp.0 == TIMER_ZORDER => {
            sync_zorder(hwnd);
            let left = CHECKS.load(Ordering::Relaxed).saturating_sub(1);
            CHECKS.store(left, Ordering::Relaxed);
            // Keep watching while lifted, so we never stay above real windows.
            if left == 0 && !RAISED.load(Ordering::Relaxed) {
                let _ = KillTimer(Some(hwnd), TIMER_ZORDER);
            }
            return LRESULT(0);
        }
        // Monitors, resolution, scaling or the taskbar changed. Let the
        // system settle, then re-fit.
        WM_DISPLAYCHANGE | WM_DPICHANGED => {
            SetTimer(Some(hwnd), TIMER_PLACE, 400, None);
        }
        WM_SETTINGCHANGE if wp.0 as u32 == SPI_SETWORKAREA.0 => {
            SetTimer(Some(hwnd), TIMER_PLACE, 400, None);
        }
        _ => {}
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mon(id: &str, primary: bool) -> MonitorInfo {
        MonitorInfo {
            id: id.into(),
            primary,
            width: 1,
            height: 1,
            work: RECT::default(),
        }
    }

    #[test]
    fn picks_monitor_with_fallback() {
        let two = [mon("A", true), mon("B", false)];
        assert_eq!(pick(&two, "primary").unwrap().id, "A");
        assert_eq!(pick(&two, "secondary").unwrap().id, "B");
        assert_eq!(pick(&two, "B").unwrap().id, "B");
        assert_eq!(pick(&two, "unplugged").unwrap().id, "A");
        assert_eq!(pick(&two[..1], "secondary").unwrap().id, "A");
        assert!(pick(&[], "primary").is_none());
    }

    #[test]
    fn style_is_click_through_and_hidden_from_alt_tab() {
        let ex = enforced_ex_style(WS_EX_APPWINDOW.0, false);
        assert_eq!(ex & WS_EX_APPWINDOW.0, 0);
        for s in [
            WS_EX_TRANSPARENT,
            WS_EX_LAYERED,
            WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW,
        ] {
            assert_ne!(ex & s.0, 0);
        }
        let clickable = enforced_ex_style(ex, true);
        assert_eq!(clickable, ex & !(WS_EX_LAYERED | WS_EX_TRANSPARENT).0);
        assert_eq!(enforced_ex_style(clickable, false), ex);
    }
}
