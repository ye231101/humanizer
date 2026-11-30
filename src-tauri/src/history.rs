use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::humanizer::{word_count, RewriteOptions};
use crate::storage;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    /// Unix time in milliseconds.
    pub created_at: i64,
    pub input: String,
    pub output: String,
    #[serde(default)]
    pub starred: bool,
    #[serde(default)]
    pub ai_score: Option<f64>,
    #[serde(default)]
    pub duration_ms: u64,
    /// Options the text was humanized with (missing for entries from 1.0.0).
    #[serde(default)]
    pub options: Option<RewriteOptions>,
}

impl Entry {
    pub fn new(
        input: String,
        output: String,
        ai_score: Option<f64>,
        duration_ms: u64,
        options: RewriteOptions,
    ) -> Self {
        let created_at = now_ms();
        Self {
            id: format!("{created_at:x}-{:04x}", fastrand::u16(..)),
            created_at,
            input,
            output,
            starred: false,
            ai_score,
            duration_ms,
            options: Some(options),
        }
    }
}

/// What the history list shows; full texts are fetched on demand.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub id: String,
    pub created_at: i64,
    pub preview: String,
    pub words_in: usize,
    pub words_out: usize,
    pub starred: bool,
    pub options: Option<RewriteOptions>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub items: Vec<Summary>,
    pub total: usize,
    pub starred: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total: usize,
    pub starred: usize,
}

pub struct History {
    path: PathBuf,
    /// Newest first.
    entries: Vec<Entry>,
}

impl History {
    pub fn load(path: PathBuf) -> Self {
        let entries = match std::fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Vec<Entry>>(&text) {
                Ok(mut entries) => {
                    entries.sort_by(|a, b| b.created_at.cmp(&a.created_at));
                    entries
                }
                Err(_) => {
                    // Keep an unreadable file aside instead of overwriting it later.
                    let backup = path.with_file_name(format!("history.corrupt-{}.json", now_ms()));
                    let _ = std::fs::rename(&path, backup);
                    Vec::new()
                }
            },
            Err(_) => Vec::new(),
        };
        Self { path, entries }
    }

    fn persist(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec(&self.entries).map_err(|e| e.to_string())?;
        storage::write_atomic(&self.path, &bytes).map_err(|e| format!("Couldn't save history: {e}"))
    }

    pub fn add(&mut self, entry: Entry, limit: u32) -> Result<(), String> {
        self.entries.insert(0, entry);
        self.trim(limit);
        self.persist()
    }

    /// Puts a deleted entry back in its chronological place (undo).
    pub fn restore(&mut self, entry: Entry) -> Result<(), String> {
        if self.entries.iter().any(|e| e.id == entry.id) {
            return Ok(());
        }
        let pos = self
            .entries
            .iter()
            .position(|e| e.created_at < entry.created_at)
            .unwrap_or(self.entries.len());
        self.entries.insert(pos, entry);
        self.persist()
    }

    /// Drops the oldest unstarred entries beyond `limit` (0 = unlimited).
    /// Starred entries are never removed automatically.
    fn trim(&mut self, limit: u32) -> bool {
        if limit == 0 {
            return false;
        }
        let starred = self.starred_count();
        let room = (limit as usize).saturating_sub(starred);
        let before = self.entries.len();
        let mut kept = 0;
        self.entries.retain(|e| {
            if e.starred {
                return true;
            }
            kept += 1;
            kept <= room
        });
        self.entries.len() != before
    }

    pub fn trim_and_save(&mut self, limit: u32) -> Result<bool, String> {
        let changed = self.trim(limit);
        if changed {
            self.persist()?;
        }
        Ok(changed)
    }

    /// Entries matching every whitespace-separated term (case-insensitive).
    pub fn list(&self, query: &str, starred_only: bool) -> Listing {
        let terms: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        let items = self
            .entries
            .iter()
            .filter(|e| !starred_only || e.starred)
            .filter(|e| {
                if terms.is_empty() {
                    return true;
                }
                let input = e.input.to_lowercase();
                let output = e.output.to_lowercase();
                terms.iter().all(|t| input.contains(t) || output.contains(t))
            })
            .map(summarize)
            .collect();
        Listing { items, total: self.entries.len(), starred: self.starred_count() }
    }

    pub fn stats(&self) -> Stats {
        Stats { total: self.entries.len(), starred: self.starred_count() }
    }

    pub fn get(&self, id: &str) -> Option<Entry> {
        self.entries.iter().find(|e| e.id == id).cloned()
    }

    pub fn all(&self) -> Vec<Entry> {
        self.entries.clone()
    }

    pub fn delete(&mut self, id: &str) -> Result<Option<Entry>, String> {
        let Some(pos) = self.entries.iter().position(|e| e.id == id) else {
            return Ok(None);
        };
        let removed = self.entries.remove(pos);
        self.persist()?;
        Ok(Some(removed))
    }

    pub fn set_starred(&mut self, id: &str, starred: bool) -> Result<bool, String> {
        let Some(entry) = self.entries.iter_mut().find(|e| e.id == id) else {
            return Ok(false);
        };
        if entry.starred == starred {
            return Ok(false);
        }
        entry.starred = starred;
        self.persist()?;
        Ok(true)
    }

    /// Removes all entries (or all unstarred ones). Returns how many were removed.
    pub fn clear(&mut self, keep_starred: bool) -> Result<usize, String> {
        let before = self.entries.len();
        if keep_starred {
            self.entries.retain(|e| e.starred);
        } else {
            self.entries.clear();
        }
        let removed = before - self.entries.len();
        if removed > 0 {
            self.persist()?;
        }
        Ok(removed)
    }

    fn starred_count(&self) -> usize {
        self.entries.iter().filter(|e| e.starred).count()
    }
}

fn summarize(entry: &Entry) -> Summary {
    let source = if entry.output.trim().is_empty() { &entry.input } else { &entry.output };
    Summary {
        id: entry.id.clone(),
        created_at: entry.created_at,
        preview: preview(source, 180),
        words_in: word_count(&entry.input),
        words_out: word_count(&entry.output),
        starred: entry.starred,
        options: entry.options.clone(),
    }
}

/// First `max` characters with whitespace collapsed.
fn preview(text: &str, max: usize) -> String {
    let mut out = String::new();
    let mut count = 0;
    for word in text.split_whitespace() {
        if count > 0 {
            out.push(' ');
            count += 1;
        }
        for ch in word.chars() {
            if count >= max {
                out.push('…');
                return out;
            }
            out.push(ch);
            count += 1;
        }
    }
    out
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_history(name: &str) -> History {
        let dir = std::env::temp_dir().join(format!("humanizer-test-{name}-{}", fastrand::u64(..)));
        History { path: dir.join("history.json"), entries: Vec::new() }
    }

    fn entry(n: i64, text: &str) -> Entry {
        Entry {
            id: format!("id{n}"),
            created_at: n,
            input: format!("input {text}"),
            output: format!("output {text}"),
            starred: false,
            ai_score: None,
            duration_ms: 0,
            options: None,
        }
    }

    #[test]
    fn old_entries_without_options_still_load() {
        let json = r#"[{"id":"a","createdAt":1,"input":"i","output":"o","starred":false,"aiScore":null,"durationMs":5}]"#;
        let entries: Vec<Entry> = serde_json::from_str(json).unwrap();
        assert_eq!(entries[0].options, None);
        let fresh = Entry::new("i".into(), "o".into(), None, 1, RewriteOptions::default());
        assert_eq!(fresh.options, Some(RewriteOptions::default()));
    }

    #[test]
    fn trims_oldest_unstarred_and_keeps_starred() {
        let mut h = temp_history("trim");
        for n in 1..=5 {
            h.add(entry(n, "x"), 0).unwrap();
        }
        h.set_starred("id1", true).unwrap();
        assert!(h.trim_and_save(3).unwrap());
        let ids: Vec<_> = h.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["id5", "id4", "id1"]);
    }

    #[test]
    fn searches_all_terms_case_insensitively() {
        let mut h = temp_history("search");
        h.add(entry(1, "Alpha beta"), 0).unwrap();
        h.add(entry(2, "beta gamma"), 0).unwrap();
        assert_eq!(h.list("BETA", false).items.len(), 2);
        assert_eq!(h.list("beta alpha", false).items.len(), 1);
        assert_eq!(h.list("delta", false).items.len(), 0);
        h.set_starred("id2", true).unwrap();
        let starred = h.list("", true);
        assert_eq!(starred.items.len(), 1);
        assert_eq!(starred.total, 2);
        assert_eq!(starred.starred, 1);
    }

    #[test]
    fn delete_and_restore_keep_order() {
        let mut h = temp_history("restore");
        for n in 1..=3 {
            h.add(entry(n, "x"), 0).unwrap();
        }
        let removed = h.delete("id2").unwrap().unwrap();
        assert_eq!(h.entries.len(), 2);
        h.restore(removed).unwrap();
        let ids: Vec<_> = h.entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["id3", "id2", "id1"]);
        // Persisted file round-trips.
        let reloaded = History::load(h.path.clone());
        assert_eq!(reloaded.entries.len(), 3);
    }

    #[test]
    fn clear_can_keep_starred() {
        let mut h = temp_history("clear");
        for n in 1..=3 {
            h.add(entry(n, "x"), 0).unwrap();
        }
        h.set_starred("id1", true).unwrap();
        assert_eq!(h.clear(true).unwrap(), 2);
        assert_eq!(h.stats().total, 1);
        assert_eq!(h.clear(false).unwrap(), 1);
        assert_eq!(h.stats().total, 0);
    }

    #[test]
    fn corrupt_file_is_set_aside() {
        let dir = std::env::temp_dir().join(format!("humanizer-test-corrupt-{}", fastrand::u64(..)));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("history.json");
        std::fs::write(&path, "{ not json").unwrap();
        let h = History::load(path.clone());
        assert_eq!(h.stats().total, 0);
        assert!(!path.exists());
        let backups = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(backups, 1);
    }

    #[test]
    fn preview_collapses_whitespace_and_truncates() {
        assert_eq!(preview("  a\n\n b  ", 10), "a b");
        assert_eq!(preview("abcdef", 3), "abc…");
    }
}
