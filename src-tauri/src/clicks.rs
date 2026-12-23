//! Lets to-do items on the desktop be clicked while the rest of the overlay
//! still lets every click through.
//!
//! A window either takes the mouse or ignores it, and one that ignores it never
//! hears the pointer arrive. So while there is something to click, a thread
//! watches where the pointer is and has the overlay take the mouse only over a
//! to-do item. With nothing to click, the thread sleeps.

use crate::overlay;
use serde::Deserialize;
use std::{
    sync::{Condvar, Mutex, MutexGuard, Once},
    time::{Duration, Instant},
};

/// Part of the overlay, in fractions of its size, so that screen scaling
/// doesn't come into it.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Area {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pointer {
    /// In fractions of the overlay's size. Beyond 0 to 1 is outside it.
    pub x: f64,
    pub y: f64,
    pub pressed: bool,
}

static AREAS: Mutex<Vec<Area>> = Mutex::new(Vec::new());
static CHANGED: Condvar = Condvar::new();
static WATCHER: Once = Once::new();

/// Quick enough that the overlay is ready before a click lands.
const MOVING: Duration = Duration::from_millis(30);
/// While the pointer rests, looking less often saves power.
const RESTING: Duration = Duration::from_millis(150);
const REST_AFTER: Duration = Duration::from_secs(2);

fn lock() -> MutexGuard<'static, Vec<Area>> {
    AREAS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Set which parts of the overlay take clicks.
pub fn set_areas(areas: Vec<Area>) {
    eprintln!("DIAG areas {areas:?}");
    *lock() = areas;
    WATCHER.call_once(|| {
        std::thread::spawn(watch);
    });
    CHANGED.notify_one();
}

/// Should the overlay take the mouse? A press that is under way stays with the
/// window it began in, so that files can still be dragged across a note.
fn wants_mouse(areas: &[Area], pointer: Option<&Pointer>, taking: bool) -> bool {
    match pointer {
        Some(p) if p.pressed && !areas.is_empty() => taking,
        Some(p) => areas
            .iter()
            .any(|a| p.x >= a.left && p.x < a.right && p.y >= a.top && p.y < a.bottom),
        None => false,
    }
}

fn watch() {
    let mut taking = false;
    let mut last = None;
    let mut moved = Instant::now();
    let mut areas = lock();
    loop {
        let pointer = overlay::pointer();
        let wanted = wants_mouse(&areas, pointer.as_ref(), taking);
        if wanted != taking {
            taking = wanted;
            overlay::set_clickable(taking);
            eprintln!("DIAG taking {taking} at {pointer:?}");
        }
        if pointer != last {
            eprintln!("DIAG pointer {pointer:?}");
            last = pointer;
            moved = Instant::now();
        }
        areas = if areas.is_empty() {
            CHANGED.wait(areas).unwrap_or_else(|e| e.into_inner())
        } else {
            let pause = if moved.elapsed() < REST_AFTER {
                MOVING
            } else {
                RESTING
            };
            CHANGED
                .wait_timeout(areas, pause)
                .unwrap_or_else(|e| e.into_inner())
                .0
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f64, y: f64, pressed: bool) -> Option<Pointer> {
        Some(Pointer { x, y, pressed })
    }

    #[test]
    fn takes_the_mouse_only_over_an_item() {
        let areas = [Area {
            left: 0.1,
            top: 0.1,
            right: 0.3,
            bottom: 0.2,
        }];
        let wants = |p: Option<Pointer>, taking| wants_mouse(&areas, p.as_ref(), taking);
        assert!(wants(at(0.2, 0.15, false), false));
        assert!(!wants(at(0.2, 0.25, false), true));
        assert!(!wants(at(-0.2, 0.15, false), true));
        assert!(!wants(None, true));
        // A drag from elsewhere passes over; a click on an item is finished.
        assert!(!wants(at(0.2, 0.15, true), false));
        assert!(wants(at(0.2, 0.25, true), true));
        // Nothing left to click always gives the mouse back.
        assert!(!wants_mouse(&[], at(0.2, 0.15, true).as_ref(), true));
    }
}
