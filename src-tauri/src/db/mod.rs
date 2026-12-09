pub mod migrations;

use crate::error::AppResult;
use rusqlite::Connection;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const DB_FILE: &str = "prr.sqlite";
pub const LOCK_FILE: &str = ".prr.lock";

/// An open library: a folder holding the database, PDFs and writing projects.
pub struct Library {
    pub root: PathBuf,
    pub conn: Connection,
}

#[derive(Debug, Serialize, Clone)]
pub struct LibraryInfo {
    pub root: String,
    pub item_count: i64,
    pub project_count: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LockConflict {
    pub host: String,
    pub since: String,
}

fn hostname() -> String {
    static HOST: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    HOST.get_or_init(|| {
        std::env::var("HOSTNAME")
            .or_else(|_| std::env::var("COMPUTERNAME"))
            .unwrap_or_else(|_| {
                std::process::Command::new("hostname")
                    .output()
                    .ok()
                    .and_then(|o| String::from_utf8(o.stdout).ok())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "unknown".into())
            })
    })
    .clone()
}

impl Library {
    pub fn is_library(root: &Path) -> bool {
        root.join(DB_FILE).exists()
    }

    /// Returns the lock holder if another machine currently has the library open.
    pub fn check_lock(root: &Path) -> Option<LockConflict> {
        let content = fs::read_to_string(root.join(LOCK_FILE)).ok()?;
        let mut parts = content.splitn(2, '\n');
        let host = parts.next()?.trim().to_string();
        let since = parts.next().unwrap_or("").trim().to_string();
        if host == hostname() {
            None
        } else {
            Some(LockConflict { host, since })
        }
    }

    /// Open (creating if needed) a library at `root`.
    pub fn open(root: &Path) -> AppResult<Self> {
        fs::create_dir_all(root)?;
        fs::create_dir_all(root.join("pdfs"))?;
        fs::create_dir_all(root.join("projects"))?;
        let mut conn = Connection::open(root.join(DB_FILE))?;
        Self::configure(&mut conn)?;
        fs::write(
            root.join(LOCK_FILE),
            format!("{}\n{}", hostname(), chrono::Utc::now().to_rfc3339()),
        )?;
        Ok(Library {
            root: root.to_path_buf(),
            conn,
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        Self::configure(&mut conn)?;
        Ok(Library {
            root: std::env::temp_dir(),
            conn,
        })
    }

    fn configure(conn: &mut Connection) -> AppResult<()> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        // Cap SQLite page cache (~8 MB) and avoid mmap/temp-in-RAM spikes on 4 GB machines.
        conn.pragma_update(None, "cache_size", -8000)?;
        conn.pragma_update(None, "temp_store", "FILE")?;
        conn.pragma_update(None, "mmap_size", 0)?;
        conn.pragma_update(None, "journal_size_limit", 33_554_432i64)?;
        migrations::migrations().to_latest(conn)?;
        Ok(())
    }

    pub fn close(self) {
        // Fold the WAL back into the main file so sync services see one consistent file.
        let _ = self
            .conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        let _ = fs::remove_file(self.root.join(LOCK_FILE));
    }

    pub fn info(&self) -> AppResult<LibraryInfo> {
        let item_count = self
            .conn
            .query_row("SELECT count(*) FROM items", [], |r| r.get(0))?;
        let project_count = self
            .conn
            .query_row("SELECT count(*) FROM projects", [], |r| r.get(0))?;
        Ok(LibraryInfo {
            root: self.root.to_string_lossy().into_owned(),
            item_count,
            project_count,
        })
    }

    pub fn abs(&self, rel: &str) -> PathBuf {
        self.root.join(rel)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_valid() {
        migrations::migrations().validate().unwrap();
    }

    #[test]
    fn open_creates_layout_and_lock() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path()).unwrap();
        assert!(dir.path().join(DB_FILE).exists());
        assert!(dir.path().join("pdfs").is_dir());
        assert!(dir.path().join(LOCK_FILE).exists());
        assert!(Library::check_lock(dir.path()).is_none());
        lib.close();
        assert!(!dir.path().join(LOCK_FILE).exists());
    }
}
