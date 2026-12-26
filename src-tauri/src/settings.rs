//! The document model (every note plus app-wide options), and loading/saving it
//! through the store plugin.

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::Shortcut;
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = ".widget-settings.json";
/// Where notes are stored since 1.1. Version 1.0 kept its single note under
/// "settings" and the theme under "uiTheme"; those are read once and left alone.
const DOC_KEY: &str = "doc";
const MAX_NOTES: usize = 50;
/// A line of a note that starts with one of these is a to-do item. Keep in step
/// with src/tasks.ts.
const TASK_OPEN: char = '☐';
const TASK_DONE: char = '☑';
const MAX_LAYOUTS: usize = 50;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Note {
    pub id: String,
    pub visible: bool,
    pub text: String,
    pub font_family: String,
    pub font_size: f64,
    pub letter_spacing: f64,
    pub line_height: f64,
    pub color: String,
    pub font_weight: String,
    pub italic: bool,
    pub text_align: String,
    pub vertical_align: String,
    /// How lines sit within the note: "auto" follows `text_align`, which also
    /// decides which side of the screen the note is on.
    pub line_align: String,
    /// Placed by hand at `x` and `y`, rather than in the spot that `text_align` and
    /// `vertical_align` name. Those then say which side of the note is held at that
    /// point, and so which way it grows.
    pub free: bool,
    /// Fractions of the screen's size.
    pub x: f64,
    pub y: f64,
    /// Untick every item when a new day starts.
    pub daily: bool,
    /// Distance from the edges of the screen, in px.
    pub padding: f64,
    /// Widest the note may get, as a percentage of the screen.
    pub max_width: f64,
    pub card: bool,
    pub card_color: String,
    pub card_opacity: f64,
    /// Space between the text and the sides of the card, in px.
    pub card_pad_x: f64,
    /// The same above and below the text.
    pub card_pad_y: f64,
    pub card_radius: f64,
    pub card_border: f64,
    pub card_border_color: String,
    /// Strength of the shadow under the card.
    pub card_shadow: f64,
    pub shadow_color: String,
    pub shadow_opacity: f64,
    pub shadow_offset_x: f64,
    pub shadow_offset_y: f64,
    pub shadow_blur: f64,
}

impl Default for Note {
    fn default() -> Self {
        Self {
            id: String::new(),
            visible: true,
            text: String::new(),
            font_family: "system-ui".into(),
            font_size: 48.0,
            letter_spacing: 0.0,
            line_height: 1.2,
            color: "#ffffff".into(),
            font_weight: "700".into(),
            italic: false,
            text_align: "left".into(),
            vertical_align: "flex-start".into(),
            line_align: "auto".into(),
            free: false,
            x: 0.5,
            y: 0.5,
            daily: false,
            padding: 40.0,
            max_width: 100.0,
            card: false,
            card_color: "#17141c".into(),
            card_opacity: 0.6,
            card_pad_x: 28.0,
            card_pad_y: 24.0,
            card_radius: 14.0,
            card_border: 0.0,
            card_border_color: "#ffffff".into(),
            card_shadow: 0.0,
            shadow_color: "#000000".into(),
            shadow_opacity: 0.7,
            shadow_offset_x: 3.0,
            shadow_offset_y: 3.0,
            shadow_blur: 10.0,
        }
    }
}

/// A named set of notes. One layout is on the desktop at a time.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Layout {
    pub id: String,
    pub name: String,
    pub notes: Vec<Note>,
}

/// Shortcuts that work in any app, such as "Ctrl+Alt+N". Empty for none.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Keys {
    pub add: String,
    pub peek: String,
    pub edit: String,
    pub toggle: String,
}

impl Default for Keys {
    fn default() -> Self {
        Self {
            add: "Ctrl+Alt+T".into(),
            peek: "Ctrl+Alt+P".into(),
            edit: "Ctrl+Alt+N".into(),
            toggle: "Ctrl+Alt+H".into(),
        }
    }
}

impl Keys {
    fn sanitized(mut self) -> Self {
        let d = Keys::default();
        for (key, fallback) in [
            (&mut self.add, d.add),
            (&mut self.peek, d.peek),
            (&mut self.edit, d.edit),
            (&mut self.toggle, d.toggle),
        ] {
            if !key.is_empty() && key.parse::<Shortcut>().is_err() {
                *key = fallback;
            }
        }
        self
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Doc {
    /// The notes of the current layout. Everything edits these; `sanitized`
    /// copies them into `layouts`, where the current layout's own list is only
    /// ever a copy.
    pub notes: Vec<Note>,
    pub layouts: Vec<Layout>,
    /// Id of the current layout.
    pub layout: String,
    /// Hides every note without changing which ones are switched on.
    pub hidden: bool,
    /// "primary", "secondary" (first non-primary), or a device name like `\\.\DISPLAY2`.
    pub display: String,
    pub theme: String,
    pub shortcuts: bool,
    pub keys: Keys,
    /// Sparks when an item is ticked.
    pub celebrate: bool,
    /// The local date when daily lists were last unticked, as 2026-12-26.
    pub day: String,
}

impl Default for Doc {
    fn default() -> Self {
        Self {
            notes: Vec::new(),
            layouts: Vec::new(),
            layout: String::new(),
            hidden: false,
            display: "primary".into(),
            theme: "system".into(),
            shortcuts: true,
            keys: Keys::default(),
            celebrate: true,
            day: String::new(),
        }
    }
}

/// What `Doc::clear_done` did to one note.
pub struct Cleared {
    id: String,
    pub count: usize,
    before: String,
    after: String,
}

fn is_task(line: &str) -> bool {
    line.starts_with([TASK_OPEN, TASK_DONE])
}

fn clamp(value: &mut f64, min: f64, max: f64, fallback: f64) {
    *value = if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    };
}

fn one_of(value: &mut String, allowed: &[&str], fallback: &str) {
    if !allowed.contains(&value.as_str()) {
        *value = fallback.into();
    }
}

fn hex_color(value: &mut String, fallback: &str) {
    let ok = value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit());
    if !ok {
        *value = fallback.into();
    }
}

/// Merge saved values over the defaults one key at a time, so a single bad
/// value doesn't throw away everything else.
fn merge<T: Default + Serialize + DeserializeOwned>(saved: &Value) -> T {
    let mut merged: Map<String, Value> = match json!(T::default()) {
        Value::Object(map) => map,
        _ => Map::new(),
    };
    if let Value::Object(saved) = saved {
        for (key, value) in saved {
            let mut candidate = merged.clone();
            candidate.insert(key.clone(), value.clone());
            if serde_json::from_value::<T>(Value::Object(candidate.clone())).is_ok() {
                merged = candidate;
            }
        }
    }
    serde_json::from_value(Value::Object(merged)).unwrap_or_default()
}

impl Note {
    /// Force every field into its valid range.
    fn sanitized(mut self) -> Self {
        let d = Note::default();
        clamp(&mut self.font_size, 8.0, 1000.0, d.font_size);
        clamp(&mut self.letter_spacing, -25.0, 100.0, d.letter_spacing);
        clamp(&mut self.line_height, 0.7, 3.0, d.line_height);
        clamp(&mut self.x, 0.0, 1.0, d.x);
        clamp(&mut self.y, 0.0, 1.0, d.y);
        clamp(&mut self.padding, 0.0, 1000.0, d.padding);
        clamp(&mut self.max_width, 10.0, 100.0, d.max_width);
        clamp(&mut self.card_opacity, 0.0, 1.0, d.card_opacity);
        clamp(&mut self.card_pad_x, 0.0, 400.0, d.card_pad_x);
        clamp(&mut self.card_pad_y, 0.0, 400.0, d.card_pad_y);
        clamp(&mut self.card_radius, 0.0, 400.0, d.card_radius);
        clamp(&mut self.card_border, 0.0, 40.0, d.card_border);
        clamp(&mut self.card_shadow, 0.0, 1.0, d.card_shadow);
        clamp(&mut self.shadow_opacity, 0.0, 1.0, d.shadow_opacity);
        clamp(&mut self.shadow_offset_x, -200.0, 200.0, d.shadow_offset_x);
        clamp(&mut self.shadow_offset_y, -200.0, 200.0, d.shadow_offset_y);
        clamp(&mut self.shadow_blur, 0.0, 200.0, d.shadow_blur);
        one_of(
            &mut self.text_align,
            &["left", "center", "right"],
            &d.text_align,
        );
        one_of(
            &mut self.vertical_align,
            &["flex-start", "center", "flex-end"],
            &d.vertical_align,
        );
        one_of(
            &mut self.line_align,
            &["auto", "left", "center", "right"],
            &d.line_align,
        );
        hex_color(&mut self.color, &d.color);
        hex_color(&mut self.card_color, &d.card_color);
        hex_color(&mut self.card_border_color, &d.card_border_color);
        hex_color(&mut self.shadow_color, &d.shadow_color);
        self
    }

    fn from_saved(saved: &Value) -> Self {
        let mut note: Note = merge(saved);
        // Cards used to be sized from the text. Keep those looking the same.
        if saved.get("cardPadX").is_none() {
            note.card_pad_x = (note.font_size * 0.9).round();
            note.card_pad_y = (note.font_size * (0.7 + (note.line_height - 1.0) / 2.0)).round();
            note.card_radius = (note.font_size * 0.45).round();
        }
        note
    }

    pub fn has_done(&self) -> bool {
        self.text.lines().any(|l| l.starts_with(TASK_DONE))
    }

    /// First line with something on it, shortened for menus.
    pub fn title(&self) -> String {
        let line = self
            .text
            .lines()
            .map(|l| l.trim_start_matches([TASK_OPEN, TASK_DONE]).trim())
            .find(|l| !l.is_empty())
            .unwrap_or("Empty note");
        let line = name_live_parts(line);
        if line.chars().count() > 32 {
            let short: String = line.chars().take(31).collect();
            format!("{}…", short.trim_end())
        } else {
            line
        }
    }
}

/// Menus say what a live part such as "{time}" is instead of showing its code. Keep
/// in step with src/live.ts.
fn name_live_parts(line: &str) -> String {
    let mut out = String::new();
    let mut rest = line;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest.find('}').map_or(0, |at| at + 1);
        let name = match &rest[..end] {
            "{time}" => "Time",
            "{day}" => "Day",
            "{date}" => "Date",
            part if part.starts_with("{countdown ") => "Countdown",
            _ => {
                out.push('{');
                rest = &rest[1..];
                continue;
            }
        };
        out.push_str(name);
        rest = &rest[end..];
    }
    out + rest
}

fn objects(list: &Value) -> impl Iterator<Item = &Value> {
    list.as_array()
        .into_iter()
        .flatten()
        .filter(|v| v.is_object())
}

fn saved_notes(list: &Value) -> Vec<Note> {
    objects(list).map(Note::from_saved).collect()
}

fn clean_notes(mut notes: Vec<Note>) -> Vec<Note> {
    notes.truncate(MAX_NOTES);
    let mut notes: Vec<_> = notes.into_iter().map(Note::sanitized).collect();
    unique_ids("note", notes.iter_mut().map(|n| &mut n.id));
    notes
}

/// Give every blank or repeated id a new one, leaving the first of each alone.
fn unique_ids<'a>(kind: &str, ids: impl Iterator<Item = &'a mut String>) {
    let mut ids: Vec<_> = ids.collect();
    let mut taken: HashSet<String> = ids.iter().map(|id| id.to_string()).collect();
    let mut seen = HashSet::new();
    for id in &mut ids {
        if id.is_empty() || seen.contains(&**id) {
            **id = (1..)
                .map(|n| format!("{kind}-{n}"))
                .find(|id| !taken.contains(id))
                .expect("there is always another number");
            taken.insert(id.to_string());
        }
        seen.insert(id.to_string());
    }
}

impl Doc {
    /// What someone sees the very first time they run the app.
    pub fn first_run() -> Self {
        Doc {
            notes: vec![Note {
                id: "note-1".into(),
                text: "Hello! I'm your first note.".into(),
                ..Note::default()
            }],
            ..Doc::default()
        }
        .sanitized()
    }

    /// Valid values everywhere, unique ids, and `layouts` in step with `notes`.
    pub fn sanitized(mut self) -> Self {
        one_of(&mut self.theme, &["system", "light", "dark"], "system");
        self.keys = self.keys.sanitized();
        self.notes = clean_notes(self.notes);
        self.layouts.truncate(MAX_LAYOUTS);
        if self.layouts.is_empty() {
            // From before layouts, when there was only the one set of notes.
            self.layouts.push(Layout {
                name: "My layout".into(),
                ..Layout::default()
            });
            self.layout = String::new();
        }
        let lost = !self.layout.is_empty() && self.layouts.iter().all(|l| l.id != self.layout);
        if lost {
            self.notes = clean_notes(self.layouts[0].notes.clone());
        }
        let current = self
            .layouts
            .iter()
            .position(|l| l.id == self.layout)
            .unwrap_or(0);
        unique_ids("layout", self.layouts.iter_mut().map(|l| &mut l.id));
        for layout in &mut self.layouts {
            let name: String = layout.name.trim().chars().take(60).collect();
            layout.name = if name.is_empty() {
                "Untitled".into()
            } else {
                name
            };
            layout.notes = clean_notes(std::mem::take(&mut layout.notes));
        }
        self.layout = self.layouts[current].id.clone();
        self.layouts[current].notes = self.notes.clone();
        self
    }

    /// Put another layout on the desktop.
    pub fn switch_layout(&mut self, id: &str) {
        for layout in &mut self.layouts {
            if layout.id == self.layout {
                layout.notes = self.notes.clone();
            }
        }
        if let Some(layout) = self.layouts.iter().find(|l| l.id == id) {
            self.notes = layout.notes.clone();
            self.layout = id.into();
        }
    }

    fn free_id(&self) -> String {
        (1..)
            .map(|n| format!("note-{n}"))
            .find(|id| self.notes.iter().all(|note| note.id != *id))
            .expect("there is always another number")
    }

    /// Add an empty note in the first free spot on the screen and return its id.
    pub fn add_note(&mut self) -> Result<String, String> {
        if self.notes.len() >= MAX_NOTES {
            return Err(format!("You can have up to {MAX_NOTES} notes."));
        }
        const SPOTS: [(&str, &str); 9] = [
            ("left", "flex-start"),
            ("right", "flex-start"),
            ("left", "flex-end"),
            ("right", "flex-end"),
            ("center", "center"),
            ("center", "flex-start"),
            ("center", "flex-end"),
            ("left", "center"),
            ("right", "center"),
        ];
        let (h, v) = SPOTS
            .into_iter()
            .find(|(h, v)| {
                self.notes
                    .iter()
                    .all(|n| n.free || n.text_align != *h || n.vertical_align != *v)
            })
            .unwrap_or(SPOTS[0]);
        let id = self.free_id();
        self.notes.push(Note {
            id: id.clone(),
            text_align: h.into(),
            vertical_align: v.into(),
            ..Note::default()
        });
        Ok(id)
    }

    /// Add a to-do list and return its id.
    pub fn add_todo(&mut self) -> Result<String, String> {
        let id = self.add_note()?;
        if let Some(note) = self.notes.iter_mut().find(|n| n.id == id) {
            // A compact card: a list is longer than a note, and needs its boxes
            // lined up and readable over any wallpaper.
            *note = Note {
                text: format!("To do\n{TASK_OPEN} "),
                font_family: "DM Sans".into(),
                font_weight: "500".into(),
                font_size: 30.0,
                line_height: 1.35,
                line_align: "left".into(),
                card: true,
                card_opacity: 0.62,
                card_radius: 20.0,
                shadow_opacity: 0.0,
                shadow_offset_x: 0.0,
                shadow_offset_y: 0.0,
                shadow_blur: 0.0,
                ..note.clone()
            };
        }
        Ok(id)
    }

    /// Write a new to-do into the wanted list, else into the first one there is,
    /// else into a new list. Returns the id of the note it went into.
    pub fn add_task(&mut self, list: Option<&str>, text: &str) -> Result<String, String> {
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        let lists = || self.notes.iter().filter(|n| n.text.lines().any(is_task));
        let found = lists()
            .find(|n| Some(n.id.as_str()) == list)
            .or_else(|| lists().find(|n| n.visible))
            .or_else(|| lists().next())
            .map(|n| n.id.clone());
        let id = match found {
            Some(id) => id,
            None => self.add_todo()?,
        };
        if let Some(note) = self.notes.iter_mut().find(|n| n.id == id) {
            let mut lines: Vec<String> = note.text.split('\n').map(String::from).collect();
            let item = format!("{TASK_OPEN} {text}");
            // An item still waiting for its words comes first.
            let blank = |l: &String| {
                l.strip_prefix(TASK_OPEN)
                    .is_some_and(|t| t.trim().is_empty())
            };
            if let Some(at) = lines.iter().position(blank) {
                lines[at] = item;
            } else {
                let after = lines.iter().rposition(|l| is_task(l));
                lines.insert(after.map_or(lines.len(), |at| at + 1), item);
            }
            note.text = lines.join("\n");
        }
        Ok(id)
    }

    /// Untick the daily lists of every layout if `day` is a new one.
    pub fn start_day(&mut self, day: &str) {
        if self.day == day {
            return;
        }
        let first = std::mem::replace(&mut self.day, day.into()).is_empty();
        if first {
            return;
        }
        let others = self.layouts.iter_mut().flat_map(|l| &mut l.notes);
        for note in self.notes.iter_mut().chain(others).filter(|n| n.daily) {
            let lines: Vec<String> = note
                .text
                .split('\n')
                .map(|l| match l.strip_prefix(TASK_DONE) {
                    Some(rest) => format!("{TASK_OPEN}{rest}"),
                    None => l.into(),
                })
                .collect();
            note.text = lines.join("\n");
        }
    }

    /// Remove every ticked item and return the text before and after, by note.
    pub fn clear_done(&mut self) -> Vec<Cleared> {
        let mut cleared = Vec::new();
        for note in &mut self.notes {
            let mut left: Vec<&str> = note.text.split('\n').collect();
            let before = left.len();
            left.retain(|l| !l.starts_with(TASK_DONE));
            let count = before - left.len();
            if count == 0 {
                continue;
            }
            // Keep a finished list a list, ready for the next to-do. The desktop
            // doesn't draw an item with no words.
            let open = format!("{TASK_OPEN} ");
            if !left.iter().any(|l| is_task(l)) {
                left.push(&open);
            }
            let after = left.join("\n");
            cleared.push(Cleared {
                id: note.id.clone(),
                count,
                before: std::mem::replace(&mut note.text, after.clone()),
                after,
            });
        }
        cleared
    }

    /// Put cleared items back, except in notes that have changed since.
    pub fn undo_clear(&mut self, cleared: Vec<Cleared>) {
        for c in cleared {
            let same = |n: &&mut Note| n.id == c.id && n.text == c.after;
            if let Some(note) = self.notes.iter_mut().find(same) {
                note.text = c.before;
            }
        }
    }

    /// Tick or untick the to-do item on one line of a note. Does nothing if that
    /// line isn't an item, as the note may have changed since it was drawn.
    pub fn set_task(&mut self, id: &str, line: usize, done: bool) {
        let Some(note) = self.notes.iter_mut().find(|n| n.id == id) else {
            return;
        };
        let mut lines: Vec<String> = note.text.split('\n').map(String::from).collect();
        let Some(item) = lines.get_mut(line) else {
            return;
        };
        if let Some(rest) = item.strip_prefix([TASK_OPEN, TASK_DONE]) {
            let mark = if done { TASK_DONE } else { TASK_OPEN };
            *item = format!("{mark}{rest}");
            note.text = lines.join("\n");
        }
    }

    pub fn from_saved(saved: &Value) -> Self {
        // Notes are merged one by one so that one bad note can't lose the rest.
        let mut rest = saved.clone();
        let mut take = |key: &str| {
            rest.as_object_mut()
                .and_then(|map| map.remove(key))
                .unwrap_or(Value::Null)
        };
        let notes = saved_notes(&take("notes"));
        let layouts = objects(&take("layouts"))
            .map(|saved| Layout {
                notes: saved_notes(&saved["notes"]),
                id: saved["id"].as_str().unwrap_or_default().into(),
                name: saved["name"].as_str().unwrap_or_default().into(),
            })
            .collect();
        Doc {
            notes,
            layouts,
            ..merge(&rest)
        }
        .sanitized()
    }

    /// Carry over the single note and theme saved by version 1.0.
    pub fn from_v1(settings: &Value, theme: &Value) -> Self {
        let mut note = Note::from_saved(settings);
        note.id = "note-1".into();
        // 1.0 used the fonts' own line height, which is about this.
        note.line_height = 1.33;
        let mut doc: Doc = merge(&json!({ "display": settings["display"], "theme": theme }));
        doc.notes = vec![note];
        doc.sanitized()
    }
}

/// The saved document, and whether this is the first time the app has run.
pub fn load<R: Runtime>(app: &AppHandle<R>) -> (Doc, bool) {
    let Ok(store) = app.store(STORE_FILE) else {
        return (Doc::first_run(), true);
    };
    if let Some(saved) = store.get(DOC_KEY) {
        return (Doc::from_saved(&saved), false);
    }
    if let Some(v1) = store.get("settings") {
        let theme = store.get("uiTheme").unwrap_or(Value::Null);
        return (Doc::from_v1(&v1, &theme), false);
    }
    (Doc::first_run(), true)
}

/// Writes are debounced by the store plugin, and flushed on exit.
pub fn save<R: Runtime>(app: &AppHandle<R>, doc: &Doc) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(DOC_KEY, json!(doc));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(value: Value) -> Note {
        Doc::from_saved(&json!({ "notes": [value] }))
            .notes
            .remove(0)
    }

    #[test]
    fn keeps_good_values_when_one_is_bad() {
        let n = note(json!({
            "text": "hi", "fontSize": "huge", "padding": 44, "clickThrough": true
        }));
        assert_eq!(n.text, "hi");
        assert_eq!(n.padding, 44.0);
        assert_eq!(n.font_size, Note::default().font_size);
    }

    #[test]
    fn clamps_and_replaces_invalid_values() {
        let n = note(json!({
            "fontSize": 99999, "shadowOpacity": -4, "color": "red;}", "textAlign": "diagonal",
            "maxWidth": 0
        }));
        assert_eq!(n.font_size, 1000.0);
        assert_eq!(n.shadow_opacity, 0.0);
        assert_eq!(n.color, "#ffffff");
        assert_eq!(n.text_align, "left");
        assert_eq!(n.max_width, 10.0);
    }

    #[test]
    fn survives_garbage() {
        assert!(Doc::from_saved(&json!([1, 2])).notes.is_empty());
        let doc = Doc::from_saved(&json!({ "notes": [3, { "text": "ok" }], "theme": "pink" }));
        assert_eq!(doc.notes.len(), 1);
        assert_eq!(doc.notes[0].text, "ok");
        assert_eq!(doc.theme, "system");
        // multi-byte characters must not break colour validation
        let n = note(json!({ "color": "\u{20ac}\u{20ac}a" }));
        assert_eq!(n.color, "#ffffff");
    }

    #[test]
    fn carries_over_version_1() {
        let v1 = json!({
            "text": "Ship it", "fontFamily": "Lexend", "fontSize": 90, "padding": 20,
            "display": "\\\\.\\DISPLAY2", "verticalAlign": "flex-end"
        });
        let doc = Doc::from_v1(&v1, &json!("dark"));
        assert_eq!(doc.notes.len(), 1);
        assert_eq!(doc.notes[0].text, "Ship it");
        assert_eq!(doc.notes[0].font_family, "Lexend");
        assert_eq!(doc.notes[0].padding, 20.0);
        assert_eq!(doc.notes[0].vertical_align, "flex-end");
        assert!(doc.notes[0].visible && !doc.notes[0].card);
        assert_eq!(doc.display, "\\\\.\\DISPLAY2");
        assert_eq!(doc.theme, "dark");
        assert_eq!(Doc::from_saved(&json!(doc)), doc);
    }

    #[test]
    fn ids_are_unique() {
        let doc = Doc::from_saved(&json!({ "notes": [{ "id": "a" }, { "id": "a" }, {}] }));
        let ids: HashSet<_> = doc.notes.iter().map(|n| &n.id).collect();
        assert_eq!(ids.len(), 3);
        assert_eq!(doc.notes[0].id, "a");
    }

    #[test]
    fn notes_from_before_layouts_become_one() {
        let doc = Doc::from_saved(&json!({
            "notes": [{ "id": "note-1", "text": "hi", "card": true, "fontSize": 20, "lineHeight": 1.2 }]
        }));
        assert_eq!(doc.layouts.len(), 1);
        assert_eq!(doc.layouts[0].id, doc.layout);
        assert_eq!(doc.layouts[0].notes, doc.notes);
        // The card keeps its size, now that line height no longer adds to it.
        assert_eq!(
            (doc.notes[0].card_pad_x, doc.notes[0].card_pad_y),
            (18.0, 16.0)
        );
        assert_eq!(Doc::from_saved(&json!(doc)), doc);
    }

    #[test]
    fn switching_layouts_keeps_both() {
        let mut doc = Doc::from_saved(&json!({
            "layout": "a",
            "notes": [{ "text": "edited" }],
            "layouts": [
                { "id": "a", "name": "A", "notes": [{ "text": "stale" }] },
                { "id": "b", "name": " ", "notes": [{ "text": "other" }] }
            ]
        }));
        assert_eq!(doc.notes[0].text, "edited");
        assert_eq!(doc.layouts[1].name, "Untitled");
        doc.switch_layout("b");
        assert_eq!(doc.notes[0].text, "other");
        doc.notes[0].text = "changed".into();
        doc.switch_layout("a");
        doc.switch_layout("nowhere");
        let doc = doc.sanitized();
        assert_eq!(doc.notes[0].text, "edited");
        assert_eq!(doc.layouts[1].notes[0].text, "changed");
    }

    #[test]
    fn a_missing_current_layout_falls_back_to_the_first() {
        let doc = Doc::from_saved(&json!({
            "layout": "gone",
            "layouts": [{ "id": "a", "notes": [{ "text": "safe" }] }, { "id": "a" }]
        }));
        assert_eq!(doc.layout, "a");
        assert_eq!(doc.notes[0].text, "safe");
        assert_ne!(doc.layouts[1].id, "a");
    }

    #[test]
    fn new_notes_take_a_free_spot() {
        let mut doc = Doc::first_run();
        doc.add_note().unwrap();
        assert_eq!(doc.notes[1].text_align, "right");
        assert_ne!(doc.notes[0].id, doc.notes[1].id);
        while doc.add_note().is_ok() {}
        assert_eq!(doc.notes.len(), MAX_NOTES);
    }

    #[test]
    fn ticks_only_the_item_that_was_clicked() {
        let mut doc = Doc::from_saved(&json!({ "notes": [
            { "id": "a", "text": "Today\n☐ Buy milk\n\n☑ Call Sam" },
            { "id": "b", "text": "☐ Other" }
        ] }));
        doc.set_task("a", 1, true);
        doc.set_task("a", 3, false);
        assert_eq!(doc.notes[0].text, "Today\n☑ Buy milk\n\n☐ Call Sam");
        let before = doc.clone();
        doc.set_task("a", 1, true);
        doc.set_task("a", 0, true);
        doc.set_task("a", 99, true);
        doc.set_task("gone", 0, true);
        assert_eq!(doc, before);
    }

    #[test]
    fn new_to_dos_go_into_a_list() {
        let mut doc = Doc::first_run();
        let id = doc.add_task(None, " Buy\n milk ").unwrap();
        assert_eq!(doc.notes[1].id, id);
        assert_eq!(doc.notes[1].text, "To do\n☐ Buy milk");
        doc.notes[1].text.push_str("\n\nThat's all");
        assert_eq!(doc.add_task(None, "Call Sam").unwrap(), id);
        assert_eq!(
            doc.notes[1].text,
            "To do\n☐ Buy milk\n☐ Call Sam\n\nThat's all"
        );
        // The chosen list wins, unless it is gone or no longer a list.
        let other = doc.add_todo().unwrap();
        assert_eq!(doc.add_task(Some(&other), "Rest").unwrap(), other);
        assert_eq!(doc.notes[2].text, "To do\n☐ Rest");
        assert_eq!(doc.add_task(Some("gone"), "x").unwrap(), id);
        assert_eq!(doc.add_task(Some("note-1"), "y").unwrap(), id);
        // A list that is switched off is only used when there is no other.
        doc.notes[1].visible = false;
        assert_eq!(doc.add_task(None, "z").unwrap(), other);
    }

    #[test]
    fn clearing_can_be_undone() {
        let mut doc = Doc::from_saved(&json!({ "notes": [
            { "id": "a", "text": "Today\n☑ One\n☐ Two\n☑ Three" },
            { "id": "b", "text": "☑ All done" },
            { "id": "c", "text": "Not a list" }
        ] }));
        let start = doc.clone();
        let cleared = doc.clear_done();
        assert_eq!(cleared.iter().map(|c| c.count).sum::<usize>(), 3);
        assert_eq!(doc.notes[0].text, "Today\n☐ Two");
        assert_eq!(doc.notes[1].text, "☐ ");
        assert_eq!(doc.notes[2].text, "Not a list");
        doc.undo_clear(cleared);
        assert_eq!(doc, start);
        // Later writing is never overwritten.
        let cleared = doc.clear_done();
        doc.notes[0].text.push('!');
        doc.undo_clear(cleared);
        assert_eq!(doc.notes[0].text, "Today\n☐ Two!");
        assert_eq!(doc.notes[1].text, "☑ All done");
    }

    #[test]
    fn daily_lists_start_fresh_in_every_layout() {
        let mut doc = Doc::from_saved(&json!({
            "layout": "a",
            "notes": [{ "text": "Habits\n☑ Walk", "daily": true }, { "text": "☑ Once" }],
            "layouts": [{ "id": "a" }, { "id": "b", "notes": [{ "text": "☑ Read", "daily": true }] }]
        }));
        // The first day it hears of isn't a new one.
        doc.start_day("2026-12-26");
        assert_eq!(doc.notes[0].text, "Habits\n☑ Walk");
        doc.start_day("2026-12-26");
        assert_eq!(doc.notes[0].text, "Habits\n☑ Walk");
        doc.start_day("2026-12-27");
        assert_eq!(doc.notes[0].text, "Habits\n☐ Walk");
        assert_eq!(doc.notes[1].text, "☑ Once");
        assert_eq!(doc.layouts[1].notes[0].text, "☐ Read");
    }

    #[test]
    fn shortcuts_that_make_no_sense_go_back_to_normal() {
        let doc = Doc::from_saved(&json!({
            "keys": { "add": "Cmd+Shift+Space", "peek": "Ctrl+Banana", "edit": "" }
        }));
        assert_eq!(doc.keys.add, "Cmd+Shift+Space");
        assert_eq!(doc.keys.peek, "Ctrl+Alt+P");
        assert_eq!(doc.keys.edit, "");
        assert_eq!(doc.keys.toggle, "Ctrl+Alt+H");
    }

    #[test]
    fn new_lists_start_with_an_open_item() {
        let mut doc = Doc::first_run();
        let id = doc.add_todo().unwrap();
        assert_eq!(doc.notes[1].id, id);
        assert_eq!(doc.notes[1].text_align, "right");
        assert_eq!(doc.notes[1].text, "To do\n☐ ");
        assert_eq!(doc.clone().sanitized().notes, doc.notes);
    }

    #[test]
    fn titles_are_short_and_never_blank() {
        assert_eq!(
            note(json!({ "text": "\n  Buy milk \nand eggs" })).title(),
            "Buy milk"
        );
        assert_eq!(note(json!({ "text": " \n" })).title(), "Empty note");
        assert_eq!(
            note(json!({ "text": "{day} {x} {countdown 2027-03-01} to go {" })).title(),
            "Day {x} Countdown to go {"
        );
        assert_eq!(
            note(json!({ "text": "☐ \n☑ Pay rent" })).title(),
            "Pay rent"
        );
        assert_eq!(
            note(json!({ "text": "é".repeat(80) }))
                .title()
                .chars()
                .count(),
            32
        );
    }
}
