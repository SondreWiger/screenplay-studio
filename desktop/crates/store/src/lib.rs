//! One SQLite file per app (`<app data dir>/store.db`) holding what makes the
//! desktop app work without a network:
//!
//! - **pages**: the app's own pages, scripts and styles as last fetched, so it
//!   opens instantly and opens at all on a plane. Served stale while a fresh
//!   copy loads in the background.
//! - **docs**: offline copies of documents, keyed by kind and id: script sync
//!   snapshots (head, elements, queue) and board/page snapshots, written on
//!   every change so a crash or a closed lid never loses a word.
//! - **kv**: settings, the Pro entitlement, window state.

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("store: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("store json: {0}")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, StoreError>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CachedResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    pub stored_at: i64,
}

pub struct Store {
    conn: Mutex<Connection>,
}

fn now_s() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Page cache budget. Oldest pages go first past it.
const PAGE_BUDGET_BYTES: i64 = 256 * 1024 * 1024;

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.busy_timeout(std::time::Duration::from_millis(2000))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS pages (
               url TEXT PRIMARY KEY, status INTEGER NOT NULL, headers TEXT NOT NULL,
               body BLOB NOT NULL, size INTEGER NOT NULL, stored_at INTEGER NOT NULL, used_at INTEGER NOT NULL);
             CREATE INDEX IF NOT EXISTS pages_used ON pages(used_at);
             CREATE TABLE IF NOT EXISTS docs (
               kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL,
               PRIMARY KEY (kind, id));",
        )?;
        Ok(Store { conn: Mutex::new(conn) })
    }

    pub fn open_memory() -> Result<Self> {
        let s = Store { conn: Mutex::new(Connection::open_in_memory()?) };
        Ok(s)
    }

    fn with<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T> {
        let c = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        Ok(f(&c)?)
    }

    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        let v: Option<String> = self.with(|c| c.query_row("SELECT value FROM kv WHERE key = ?1", params![key], |r| r.get(0)).optional())?;
        v.map(|v| serde_json::from_str(&v).map_err(Into::into)).transpose()
    }

    pub fn set<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        let v = serde_json::to_string(value)?;
        self.with(|c| c.execute("INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, v]))?;
        Ok(())
    }

    pub fn remove(&self, key: &str) -> Result<()> {
        self.with(|c| c.execute("DELETE FROM kv WHERE key = ?1", params![key]))?;
        Ok(())
    }

    pub fn page(&self, url: &str) -> Result<Option<CachedResponse>> {
        self.with(|c| {
            let hit = c
                .query_row("SELECT status, headers, body, stored_at FROM pages WHERE url = ?1", params![url], |r| {
                    Ok((r.get::<_, u16>(0)?, r.get::<_, String>(1)?, r.get::<_, Vec<u8>>(2)?, r.get::<_, i64>(3)?))
                })
                .optional()?;
            if hit.is_some() {
                c.execute("UPDATE pages SET used_at = ?1 WHERE url = ?2", params![now_s(), url])?;
            }
            Ok(hit)
        })?
        .map(|(status, h, body, stored_at)| Ok(CachedResponse { status, headers: serde_json::from_str(&h)?, body, stored_at }))
        .transpose()
    }

    pub fn put_page(&self, url: &str, status: u16, headers: &[(String, String)], body: &[u8]) -> Result<()> {
        let h = serde_json::to_string(headers)?;
        let now = now_s();
        self.with(|c| {
            c.execute(
                "INSERT OR REPLACE INTO pages (url, status, headers, body, size, stored_at, used_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
                params![url, status, h, body, body.len() as i64, now],
            )?;
            let total: i64 = c.query_row("SELECT COALESCE(SUM(size), 0) FROM pages", [], |r| r.get(0))?;
            if total > PAGE_BUDGET_BYTES {
                // Drop the least recently used quarter.
                c.execute("DELETE FROM pages WHERE url IN (SELECT url FROM pages ORDER BY used_at LIMIT (SELECT COUNT(*) / 4 + 1 FROM pages))", [])?;
            }
            Ok(())
        })
    }

    pub fn doc<T: DeserializeOwned>(&self, kind: &str, id: &str) -> Result<Option<T>> {
        let v: Option<String> = self.with(|c| c.query_row("SELECT body FROM docs WHERE kind = ?1 AND id = ?2", params![kind, id], |r| r.get(0)).optional())?;
        v.map(|v| serde_json::from_str(&v).map_err(Into::into)).transpose()
    }

    pub fn put_doc<T: Serialize>(&self, kind: &str, id: &str, body: &T) -> Result<()> {
        let b = serde_json::to_string(body)?;
        self.with(|c| c.execute(
            "INSERT INTO docs (kind, id, body, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(kind, id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
            params![kind, id, b, now_s()],
        ))?;
        Ok(())
    }

    pub fn docs(&self, kind: &str) -> Result<Vec<(String, i64)>> {
        self.with(|c| {
            let mut st = c.prepare("SELECT id, updated_at FROM docs WHERE kind = ?1 ORDER BY updated_at DESC")?;
            let rows = st.query_map(params![kind], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect()
        })
    }

    pub fn remove_doc(&self, kind: &str, id: &str) -> Result<()> {
        self.with(|c| c.execute("DELETE FROM docs WHERE kind = ?1 AND id = ?2", params![kind, id]))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn survives_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("store.db");
        {
            let s = Store::open(&p).unwrap();
            s.set("theme", &"dark").unwrap();
            s.put_page("https://x/app.js", 200, &[("content-type".into(), "text/javascript".into())], b"ok").unwrap();
            s.put_doc("script", "abc", &serde_json::json!({ "head": 7, "queue": [] })).unwrap();
        }
        let s = Store::open(&p).unwrap();
        assert_eq!(s.get::<String>("theme").unwrap().as_deref(), Some("dark"));
        assert_eq!(s.page("https://x/app.js").unwrap().unwrap().body, b"ok");
        assert_eq!(s.doc::<serde_json::Value>("script", "abc").unwrap().unwrap()["head"], 7);
        assert_eq!(s.docs("script").unwrap().len(), 1);
    }
}
