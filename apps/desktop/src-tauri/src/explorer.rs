use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExplorerEntry {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub entry_type: String,
    pub size: i64,
    pub mode: String,
    pub modified: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(rename = "kindLabel", default, skip_serializing_if = "Option::is_none")]
    pub kind_label: Option<String>,
}

/// Natural case-insensitive comparison matching JS `Intl.Collator({ numeric: true, sensitivity: "base" })`.
fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut ia = a.chars().peekable();
    let mut ib = b.chars().peekable();

    loop {
        match (ia.peek().copied(), ib.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(ca), Some(cb)) if ca.is_ascii_digit() && cb.is_ascii_digit() => {
                let mut na = String::new();
                while let Some(c) = ia.peek().copied() {
                    if c.is_ascii_digit() {
                        na.push(c);
                        ia.next();
                    } else {
                        break;
                    }
                }
                let mut nb = String::new();
                while let Some(c) = ib.peek().copied() {
                    if c.is_ascii_digit() {
                        nb.push(c);
                        ib.next();
                    } else {
                        break;
                    }
                }
                let trimmed_a = na.trim_start_matches('0');
                let trimmed_b = nb.trim_start_matches('0');
                let ord = trimmed_a
                    .len()
                    .cmp(&trimmed_b.len())
                    .then_with(|| trimmed_a.cmp(trimmed_b))
                    .then_with(|| na.len().cmp(&nb.len()));
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            (Some(ca), Some(cb)) => {
                let la = ca.to_lowercase().to_string();
                let lb = cb.to_lowercase().to_string();
                let ord = la.cmp(&lb);
                if ord != Ordering::Equal {
                    return ord;
                }
                ia.next();
                ib.next();
            }
        }
    }
}

fn fallback_kind(entry: &ExplorerEntry) -> String {
    if let Some(label) = &entry.kind_label {
        return label.clone();
    }
    if entry.entry_type == "dir" {
        return "Folder".to_string();
    }
    if let Some(dot) = entry.name.rfind('.') {
        if dot > 0 && dot + 1 < entry.name.len() {
            return format!("{} File", entry.name[dot + 1..].to_uppercase());
        }
    }
    "Document".to_string()
}

/// Pure in-memory filter + folder-first sort command for large File Explorer directories.
/// Performs no filesystem, shell, or network access.
#[tauri::command]
pub fn sort_filter_entries(
    entries: Vec<ExplorerEntry>,
    query: String,
    sort_by: String,
    sort_dir: String,
) -> Vec<ExplorerEntry> {
    let needle = query.trim().to_lowercase();
    let mut filtered: Vec<ExplorerEntry> = if needle.is_empty() {
        entries
    } else {
        entries
            .into_iter()
            .filter(|entry| entry.name.to_lowercase().contains(&needle))
            .collect()
    };

    let desc = sort_dir.eq_ignore_ascii_case("desc");

    filtered.sort_by(|a, b| {
        let a_dir = a.entry_type == "dir";
        let b_dir = b.entry_type == "dir";
        if a_dir != b_dir {
            return if a_dir {
                Ordering::Less
            } else {
                Ordering::Greater
            };
        }

        let cmp = match sort_by.as_str() {
            "modified" => a.modified.cmp(&b.modified),
            "size" => a.size.cmp(&b.size),
            "kind" => natural_cmp(&fallback_kind(a), &fallback_kind(b)),
            _ => natural_cmp(&a.name, &b.name),
        };

        let oriented = if desc { cmp.reverse() } else { cmp };
        if oriented != Ordering::Equal {
            oriented
        } else {
            natural_cmp(&a.name, &b.name)
        }
    });

    filtered
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(name: &str, kind: &str, size: i64, modified: &str, label: Option<&str>) -> ExplorerEntry {
        ExplorerEntry {
            name: name.to_string(),
            path: format!("/{}", name),
            entry_type: kind.to_string(),
            size,
            mode: if kind == "dir" {
                "drwxr-xr-x".to_string()
            } else {
                "-rw-r--r--".to_string()
            },
            modified: modified.to_string(),
            mime: None,
            kind_label: label.map(|s| s.to_string()),
        }
    }

    #[test]
    fn keeps_folders_first_and_sorts_naturally() {
        let entries = vec![
            item("file10.txt", "file", 10, "2026-01-01", None),
            item("file2.txt", "file", 20, "2026-01-02", None),
            item("zeta", "dir", 0, "2026-01-01", None),
            item("Alpha", "dir", 0, "2026-01-01", None),
        ];
        let out = sort_filter_entries(entries, "".into(), "name".into(), "asc".into());
        let names: Vec<_> = out.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["Alpha", "zeta", "file2.txt", "file10.txt"]);
    }

    #[test]
    fn filters_case_insensitively_and_sorts_by_size_desc() {
        let entries = vec![
            item("app.log", "file", 100, "2026-01-01", None),
            item("APP.conf", "file", 500, "2026-01-01", None),
            item("other.txt", "file", 999, "2026-01-01", None),
        ];
        let out = sort_filter_entries(entries, "app".into(), "size".into(), "desc".into());
        let names: Vec<_> = out.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["APP.conf", "app.log"]);
    }

    #[test]
    fn uses_kind_label_when_provided() {
        let entries = vec![
            item("z.txt", "file", 1, "2026-01-01", Some("Plain Text")),
            item("a.rs", "file", 1, "2026-01-01", Some("Code")),
        ];
        let out = sort_filter_entries(entries, "".into(), "kind".into(), "asc".into());
        assert_eq!(out[0].name, "a.rs");
        assert_eq!(out[1].name, "z.txt");
    }
}
