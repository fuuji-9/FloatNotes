//! The settings model, and loading/saving it through the store plugin.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = ".widget-settings.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub text: String,
    pub font_family: String,
    pub font_size: f64,
    pub letter_spacing: f64,
    pub color: String,
    pub font_weight: String,
    pub text_align: String,
    pub vertical_align: String,
    pub padding: f64,
    /// "primary", "secondary" (first non-primary), or a device name like `\\.\DISPLAY2`.
    pub display: String,
    pub shadow_color: String,
    pub shadow_opacity: f64,
    pub shadow_offset_x: f64,
    pub shadow_offset_y: f64,
    pub shadow_blur: f64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            text: "your text goes here".into(),
            font_family: "system-ui".into(),
            font_size: 48.0,
            letter_spacing: 0.0,
            color: "#ffffff".into(),
            font_weight: "700".into(),
            text_align: "left".into(),
            vertical_align: "flex-start".into(),
            padding: 20.0,
            display: "primary".into(),
            shadow_color: "#000000".into(),
            shadow_opacity: 0.7,
            shadow_offset_x: 3.0,
            shadow_offset_y: 3.0,
            shadow_blur: 10.0,
        }
    }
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

impl Settings {
    /// Force every field into its valid range.
    pub fn sanitized(mut self) -> Self {
        let d = Settings::default();
        clamp(&mut self.font_size, 8.0, 1000.0, d.font_size);
        clamp(&mut self.letter_spacing, -25.0, 100.0, d.letter_spacing);
        clamp(&mut self.padding, 0.0, 1000.0, d.padding);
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
        hex_color(&mut self.color, &d.color);
        hex_color(&mut self.shadow_color, &d.shadow_color);
        self
    }

    /// Merge saved values over the defaults one key at a time, so a single bad
    /// value doesn't throw away everything else.
    pub fn from_saved(saved: &Value) -> Self {
        let mut merged: Map<String, Value> = match json!(Settings::default()) {
            Value::Object(map) => map,
            _ => Map::new(),
        };
        if let Value::Object(saved) = saved {
            for (key, value) in saved {
                let mut candidate = merged.clone();
                candidate.insert(key.clone(), value.clone());
                if serde_json::from_value::<Settings>(Value::Object(candidate.clone())).is_ok() {
                    merged = candidate;
                }
            }
        }
        serde_json::from_value::<Settings>(Value::Object(merged))
            .unwrap_or_default()
            .sanitized()
    }
}

pub fn sanitize_theme(theme: &str) -> String {
    match theme {
        "light" | "dark" => theme.into(),
        _ => "system".into(),
    }
}

pub fn load<R: Runtime>(app: &AppHandle<R>) -> (Settings, String) {
    let Ok(store) = app.store(STORE_FILE) else {
        return (Settings::default(), "system".into());
    };
    let settings = Settings::from_saved(&store.get("settings").unwrap_or(Value::Null));
    let theme = store
        .get("uiTheme")
        .and_then(|v| v.as_str().map(sanitize_theme))
        .unwrap_or_else(|| "system".into());
    (settings, theme)
}

/// Writes are debounced by the store plugin, and flushed on exit.
pub fn save<R: Runtime>(
    app: &AppHandle<R>,
    settings: &Settings,
    theme: &str,
) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set("settings", json!(settings));
    store.set("uiTheme", json!(theme));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_good_values_when_one_is_bad() {
        let s = Settings::from_saved(&json!({
            "text": "hi", "fontSize": "huge", "padding": 40, "clickThrough": true
        }));
        assert_eq!(s.text, "hi");
        assert_eq!(s.padding, 40.0);
        assert_eq!(s.font_size, Settings::default().font_size);
    }

    #[test]
    fn clamps_and_replaces_invalid_values() {
        let s = Settings::from_saved(&json!({
            "fontSize": 99999, "shadowOpacity": -4, "color": "red;}", "textAlign": "diagonal"
        }));
        assert_eq!(s.font_size, 1000.0);
        assert_eq!(s.shadow_opacity, 0.0);
        assert_eq!(s.color, "#ffffff");
        assert_eq!(s.text_align, "left");
    }

    #[test]
    fn allows_empty_text_and_survives_garbage() {
        assert_eq!(Settings::from_saved(&json!({ "text": "" })).text, "");
        assert_eq!(Settings::from_saved(&json!([1, 2])), Settings::default());
        // multi-byte characters must not break colour validation
        let s = Settings::from_saved(&json!({ "color": "\u{20ac}\u{20ac}a" }));
        assert_eq!(s.color, "#ffffff");
    }
}
