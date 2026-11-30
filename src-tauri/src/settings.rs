use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::humanizer::RewriteOptions;
use crate::storage;

pub const FONT_MIN: u32 = 12;
pub const FONT_MAX: u32 = 24;
pub const DEFAULT_ACCENT: &str = "#fc8b3e"; // the orange from the app icon
/// Allowed history sizes; 0 means unlimited.
pub const HISTORY_LIMITS: [u32; 6] = [50, 100, 200, 500, 1000, 0];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// "system", "light" or "dark".
    pub theme: String,
    /// Accent color as "#rrggbb".
    pub accent: String,
    /// Base UI font size in CSS pixels.
    pub font_size: u32,
    pub save_history: bool,
    pub history_limit: u32,
    pub sidebar_open: bool,
    /// Highlight the words the humanizer changed in the result.
    pub show_changes: bool,
    /// Last used Rewrite level, Writing level and Tone (flat `mode`,
    /// `writingLevel` and `tone` keys).
    #[serde(flatten)]
    pub rewrite: RewriteOptions,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            accent: DEFAULT_ACCENT.into(),
            font_size: 15,
            save_history: true,
            history_limit: 200,
            sidebar_open: true,
            show_changes: true,
            rewrite: RewriteOptions::default(),
        }
    }
}

impl Settings {
    pub fn sanitized(mut self) -> Self {
        if !matches!(self.theme.as_str(), "system" | "light" | "dark") {
            self.theme = "system".into();
        }
        self.accent = normalize_hex(&self.accent).unwrap_or_else(|| DEFAULT_ACCENT.into());
        self.font_size = self.font_size.clamp(FONT_MIN, FONT_MAX);
        if !HISTORY_LIMITS.contains(&self.history_limit) {
            self.history_limit = Settings::default().history_limit;
        }
        self.rewrite = self.rewrite.sanitized();
        self
    }

    pub fn window_theme(&self) -> Option<tauri::Theme> {
        match self.theme.as_str() {
            "light" => Some(tauri::Theme::Light),
            "dark" => Some(tauri::Theme::Dark),
            _ => None,
        }
    }

    /// Applies the known keys of a partial JSON object on top of `self`.
    /// Values of the wrong type leave the settings unchanged.
    pub fn merged(&self, patch: &Value) -> Settings {
        let Ok(mut value) = serde_json::to_value(self) else {
            return self.clone();
        };
        if let (Some(target), Some(patch)) = (value.as_object_mut(), patch.as_object()) {
            for (key, new_value) in patch {
                if target.contains_key(key) {
                    target.insert(key.clone(), new_value.clone());
                }
            }
        }
        serde_json::from_value::<Settings>(value)
            .map(Settings::sanitized)
            .unwrap_or_else(|_| self.clone())
    }
}

fn normalize_hex(input: &str) -> Option<String> {
    let hex = input.trim().trim_start_matches('#');
    let hex = if hex.len() == 3 {
        hex.chars().flat_map(|c| [c, c]).collect::<String>()
    } else {
        hex.to_owned()
    };
    (hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit())).then(|| format!("#{}", hex.to_ascii_lowercase()))
}

pub fn load(path: &Path) -> Settings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<Settings>(&text).ok())
        .unwrap_or_default()
        .sanitized()
}

pub fn save(path: &Path, settings: &Settings) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    storage::write_atomic(path, &bytes).map_err(|e| format!("Couldn't save settings: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sanitizes_bad_values() {
        let s = Settings {
            theme: "neon".into(),
            accent: "zzz".into(),
            font_size: 99,
            history_limit: 7,
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(s.theme, "system");
        assert_eq!(s.accent, DEFAULT_ACCENT);
        assert_eq!(s.font_size, FONT_MAX);
        assert_eq!(s.history_limit, 200);
    }

    #[test]
    fn merges_partial_patches() {
        let base = Settings::default();
        let merged = base.merged(&json!({ "theme": "dark", "accent": "#ABC", "unknown": 1 }));
        assert_eq!(merged.theme, "dark");
        assert_eq!(merged.accent, "#aabbcc");
        assert_eq!(merged.font_size, base.font_size);
        // Wrong type: ignored as a whole.
        assert_eq!(base.merged(&json!({ "fontSize": "huge" })), base);
    }

    #[test]
    fn missing_fields_use_defaults() {
        let s: Settings = serde_json::from_str(r#"{ "theme": "light" }"#).unwrap();
        assert_eq!(s.theme, "light");
        assert_eq!(s.font_size, 15);
        assert!(s.save_history);
        assert!(s.show_changes);
        assert_eq!(s.rewrite, RewriteOptions::default());
    }

    #[test]
    fn rewrite_options_are_flat_keys() {
        let base = Settings::default();
        let value = serde_json::to_value(&base).unwrap();
        assert_eq!(value["mode"], "bypass");
        assert_eq!(value["tone"], "standard");
        assert!(value["writingLevel"].is_null());

        let merged = base.merged(&json!({ "mode": "quality", "writingLevel": "advanced", "tone": "informal" }));
        assert_eq!(merged.rewrite.mode, "quality");
        assert_eq!(merged.rewrite.writing_level.as_deref(), Some("advanced"));
        assert_eq!(merged.rewrite.tone, "informal");
        // Back to Default, and unknown values fall back to the defaults.
        let reset = merged.merged(&json!({ "writingLevel": null, "mode": "max" }));
        assert_eq!(reset.rewrite.writing_level, None);
        assert_eq!(reset.rewrite.mode, "bypass");
    }
}
