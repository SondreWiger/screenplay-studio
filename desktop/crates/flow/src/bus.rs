//! Moving items between the three apps on one machine.
//!
//! Two parts, so nothing is lost and nothing waits:
//! 1. **Inbox**: a small SQLite file every Northem app on this machine shares
//!    (`<data dir>/Northem/flow.db`). Sending writes the item there first, so
//!    it survives the target being closed, busy or crashing.
//! 2. **Poke**: each running app listens on a local socket (a named pipe on
//!    Windows). After writing, the sender pokes the target, which reads its
//!    inbox at once. A poke is one byte over a local socket: well under a
//!    millisecond. If nobody answers, the shell opens the target app with its
//!    URL scheme and it drains the inbox on start.
//!
//! The same file keeps the **shelf**: the last items that moved, shown in
//! every app so a scene can be picked up in one app and dropped later in another.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::thread;

use interprocess::local_socket::{prelude::*, GenericFilePath, GenericNamespaced, ListenerOptions, Name, Stream};
use rusqlite::{params, Connection, OptionalExtension};

use crate::item::{now_ms, App, FlowItem};

#[derive(Debug, thiserror::Error)]
pub enum FlowError {
    #[error("flow store: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("flow item: {0}")]
    Json(#[from] serde_json::Error),
    #[error("flow socket: {0}")]
    Io(#[from] std::io::Error),
    #[error("flow item refused: {0}")]
    Invalid(&'static str),
}

/// The folder all Northem desktop apps share on this machine.
pub fn shared_dir() -> PathBuf {
    dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Northem")
}

const SHELF_KEEP: i64 = 50;

pub struct Inbox {
    conn: Connection,
}

impl Inbox {
    pub fn open_default() -> Result<Self, FlowError> {
        let dir = shared_dir();
        std::fs::create_dir_all(&dir)?;
        Self::open(&dir.join("flow.db"))
    }

    pub fn open(path: &Path) -> Result<Self, FlowError> {
        let conn = Connection::open(path)?;
        // WAL: three apps read and write the same file at once without waiting.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.busy_timeout(std::time::Duration::from_millis(2000))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS flow_items (
               id TEXT PRIMARY KEY,
               target TEXT,            -- null: on the shelf only
               source TEXT NOT NULL,
               item TEXT NOT NULL,
               created_at INTEGER NOT NULL,
               delivered_at INTEGER
             );
             CREATE INDEX IF NOT EXISTS flow_pending ON flow_items(target, delivered_at);
             CREATE INDEX IF NOT EXISTS flow_recent ON flow_items(created_at DESC);",
        )?;
        Ok(Inbox { conn })
    }

    /// Puts an item in `target`'s inbox (or on the shelf when `None`).
    pub fn put(&self, target: Option<App>, item: &FlowItem) -> Result<(), FlowError> {
        item.validate().map_err(FlowError::Invalid)?;
        self.conn.execute(
            "INSERT OR REPLACE INTO flow_items (id, target, source, item, created_at, delivered_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL)",
            params![item.id, target.map(App::key), item.source.app.key(), serde_json::to_string(item)?, item.created_at],
        )?;
        self.conn.execute(
            "DELETE FROM flow_items WHERE delivered_at IS NOT NULL AND id NOT IN (SELECT id FROM flow_items ORDER BY created_at DESC LIMIT ?1)",
            params![SHELF_KEEP],
        )?;
        Ok(())
    }

    /// Everything waiting for `app`, oldest first, marked delivered in the same
    /// transaction so two windows never both take an item.
    pub fn take(&mut self, app: App) -> Result<Vec<FlowItem>, FlowError> {
        let tx = self.conn.transaction()?;
        let rows: Vec<(String, String)> = {
            let mut st = tx.prepare("SELECT id, item FROM flow_items WHERE target = ?1 AND delivered_at IS NULL ORDER BY created_at")?;
            let rows = st.query_map(params![app.key()], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        let now = now_ms();
        for (id, _) in &rows {
            tx.execute("UPDATE flow_items SET delivered_at = ?1 WHERE id = ?2", params![now, id])?;
        }
        tx.commit()?;
        rows.into_iter().map(|(_, j)| Ok(serde_json::from_str(&j)?)).collect()
    }

    /// The shelf: the most recent items that moved between apps, newest first.
    pub fn shelf(&self, limit: usize) -> Result<Vec<FlowItem>, FlowError> {
        let mut st = self.conn.prepare("SELECT item FROM flow_items ORDER BY created_at DESC LIMIT ?1")?;
        let rows = st.query_map(params![limit as i64], |r| r.get::<_, String>(0))?;
        rows.map(|j| Ok(serde_json::from_str(&j?)?)).collect()
    }

    pub fn get(&self, id: &str) -> Result<Option<FlowItem>, FlowError> {
        let j: Option<String> = self.conn.query_row("SELECT item FROM flow_items WHERE id = ?1", params![id], |r| r.get(0)).optional()?;
        j.map(|j| serde_json::from_str(&j).map_err(Into::into)).transpose()
    }
}

fn socket_name(app: App) -> std::io::Result<Name<'static>> {
    let base = format!("northem-flow-{}", app.key());
    if GenericNamespaced::is_supported() {
        format!("{base}.sock").to_ns_name::<GenericNamespaced>()
    } else {
        // macOS has no socket namespace: a file in the user's temp dir.
        std::env::temp_dir().join(format!("{base}.sock")).to_fs_name::<GenericFilePath>()
    }
}

/// Tells `app` to read its inbox. `Ok(false)` means it is not running.
pub fn poke(app: App) -> bool {
    let Ok(name) = socket_name(app) else { return false };
    match Stream::connect(name) {
        Ok(mut s) => s.write_all(b"!").is_ok(),
        Err(_) => false,
    }
}

/// Listens for pokes and calls `on_poke` for each, on a background thread.
pub fn listen(app: App, on_poke: impl Fn() + Send + 'static) -> Result<thread::JoinHandle<()>, FlowError> {
    let name = socket_name(app)?;
    if !GenericNamespaced::is_supported() {
        // A file socket left by a crash would block the bind.
        let _ = std::fs::remove_file(std::env::temp_dir().join(format!("northem-flow-{}.sock", app.key())));
    }
    let listener = ListenerOptions::new().name(name).create_sync()?;
    Ok(thread::spawn(move || {
        for conn in listener.incoming() {
            let Ok(mut c) = conn else { continue };
            let mut b = [0u8; 1];
            if c.read(&mut b).is_ok() {
                on_poke();
            }
        }
    }))
}

/// Send: inbox first, then poke. Returns whether the target was running.
pub fn send(inbox: &Inbox, to: App, item: &FlowItem) -> Result<bool, FlowError> {
    inbox.put(Some(to), item)?;
    Ok(poke(to))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::item::{FlowKind, FlowSource};
    use std::sync::mpsc;

    fn item(text: &str) -> FlowItem {
        FlowItem::new(FlowKind::Text, "", text, FlowSource { app: App::Sps, doc_id: None, item_id: None, url: None })
    }

    #[test]
    fn inbox_delivers_once_and_keeps_a_shelf() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("flow.db");
        let a = Inbox::open(&path).unwrap();
        let mut b = Inbox::open(&path).unwrap();
        a.put(Some(App::Cinderra), &item("one")).unwrap();
        a.put(Some(App::Cinderra), &item("two")).unwrap();
        a.put(Some(App::Graphite), &item("three")).unwrap();
        let got = b.take(App::Cinderra).unwrap();
        assert_eq!(got.iter().map(|i| i.text.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        assert!(b.take(App::Cinderra).unwrap().is_empty());
        assert_eq!(a.shelf(10).unwrap().len(), 3);
        let mut bad = item("x");
        bad.url = Some("javascript:alert(1)".into());
        assert!(a.put(None, &bad).is_err());
    }

    #[test]
    fn poke_reaches_a_listener_fast() {
        // A unique app per test run would need more apps; Graphite is unused elsewhere in tests.
        let (tx, rx) = mpsc::channel();
        let _h = listen(App::Graphite, move || { let _ = tx.send(()); }).unwrap();
        let t = std::time::Instant::now();
        assert!(poke(App::Graphite));
        rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
        assert!(t.elapsed() < std::time::Duration::from_millis(100), "poke took {:?}", t.elapsed());
    }
}
