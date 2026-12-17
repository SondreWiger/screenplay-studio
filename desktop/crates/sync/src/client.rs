//! Device side of the op log (`src/lib/sync/client.ts`), for the desktop apps.
//!
//! - Every local change is applied at once and queued as an op.
//! - The queue keeps one edit per element and the text its first queued edit was
//!   based on, so the server can merge three ways.
//! - `sync()` pushes the queue and catches up in one round trip. Ops stay queued
//!   until the server has answered for them, so going offline mid-push loses
//!   nothing; the server ignores op_ids it has seen.
//! - An op that is on its way is never changed. A change made meanwhile becomes a
//!   new op (an edit based on the sent text; a delete with base_rev -1 until the
//!   server answers).

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::engine::{ordered, replay};
use crate::keys::{key_between, KeyError};
use crate::ops::*;

/// How the client reaches the server. The desktop shell implements it over
/// HTTPS; tests implement it over an in-memory engine.
pub trait SyncTransport {
    type Error;
    fn push(&self, body: PushBody) -> impl Future<Output = Result<PushResponse, Self::Error>>;
    fn pull(&self, since: i64) -> impl Future<Output = Result<PullResponse, Self::Error>>;
}

/// What a device keeps between sessions. Same shape as the web's and the apps'.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SyncSnapshot {
    pub head: i64,
    pub elements: Vec<SyncElement>,
    pub queue: Vec<ScriptOp>,
}

pub struct ScriptSyncClient {
    pub client_id: String,
    pub head: i64,
    base: HashMap<String, SyncElement>,
    pub queue: Vec<ScriptOp>,
    seq: u64,
    inflight: HashSet<String>,
    pub conflicts: Vec<OpResult>,
    new_id: Box<dyn FnMut() -> String + Send>,
}

fn base36(mut n: u128) -> String {
    const D: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if n == 0 {
        return "0".into();
    }
    let mut s = Vec::new();
    while n > 0 {
        s.push(D[(n % 36) as usize]);
        n /= 36;
    }
    s.reverse();
    String::from_utf8(s).unwrap()
}

impl ScriptSyncClient {
    pub fn new(client_id: impl Into<String>) -> Self {
        Self::with_ids(client_id, || uuid::Uuid::new_v4().to_string())
    }

    pub fn with_ids(client_id: impl Into<String>, new_id: impl FnMut() -> String + Send + 'static) -> Self {
        Self {
            client_id: client_id.into(),
            head: 0,
            base: HashMap::new(),
            queue: Vec::new(),
            seq: 0,
            inflight: HashSet::new(),
            conflicts: Vec::new(),
            new_id: Box::new(new_id),
        }
    }

    pub fn load(&mut self, s: SyncSnapshot) {
        self.head = s.head;
        self.base = s.elements.into_iter().map(|e| (e.id.clone(), e)).collect();
        self.queue = s.queue;
    }

    pub fn save(&self) -> SyncSnapshot {
        SyncSnapshot { head: self.head, elements: ordered(self.base.values()), queue: self.queue.clone() }
    }

    /// Server state with the local queue on top: what the editor shows.
    pub fn elements(&self) -> Vec<SyncElement> {
        let mut view = self.base.clone();
        for op in &self.queue {
            match op {
                ScriptOp::Insert { element_id, sort_key, fields, .. } => {
                    view.insert(element_id.clone(), SyncElement { fields: fields.clone(), id: element_id.clone(), sort_key: sort_key.clone(), rev: 0 });
                }
                ScriptOp::Delete { element_id, .. } => {
                    view.remove(element_id);
                }
                ScriptOp::Move { element_id, sort_key, .. } => {
                    if let Some(cur) = view.get_mut(element_id) {
                        cur.sort_key = sort_key.clone();
                    }
                }
                ScriptOp::Edit { element_id, content, attrs, .. } => {
                    if let Some(cur) = view.get_mut(element_id) {
                        let mut f = cur.fields.clone().with_attrs(attrs.as_ref());
                        if let Some(c) = content {
                            f.content = c.clone();
                        }
                        cur.fields = f;
                    }
                }
            }
        }
        ordered(view.values())
    }

    fn op_id(&mut self) -> String {
        self.seq += 1;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let id = (self.new_id)();
        format!("{}:{}:{}:{}", self.client_id, base36(now), base36(self.seq as u128), &id[..id.len().min(8)])
    }

    fn key_after(els: &[SyncElement], after: Option<&str>) -> Result<String, KeyError> {
        let i = after.and_then(|a| els.iter().position(|e| e.id == a));
        let lo = i.map(|i| els[i].sort_key.as_str());
        // Two devices that inserted at the same spot offline can leave equal
        // keys (ties go by id). Place after the whole tie, never between equals.
        let start = i.map_or(0, |i| i + 1);
        let hi = els[start.min(els.len())..].iter().map(|e| e.sort_key.as_str()).find(|k| lo.is_none_or(|lo| k.as_bytes() > lo.as_bytes()));
        key_between(lo, hi)
    }

    /// Index of an open (not in-flight) op of `kind` for this element.
    fn open(&self, kind: &str, id: &str) -> Option<usize> {
        self.queue.iter().position(|o| {
            o.element_id() == id
                && !self.inflight.contains(o.op_id())
                && matches!((kind, o), ("insert", ScriptOp::Insert { .. }) | ("edit", ScriptOp::Edit { .. }))
        })
    }

    fn queued_text(&self, id: &str) -> Option<String> {
        self.queue.iter().rev().filter(|o| o.element_id() == id).find_map(|o| match o {
            ScriptOp::Insert { fields, .. } => Some(fields.content.clone()),
            ScriptOp::Edit { content: Some(c), .. } => Some(c.clone()),
            _ => None,
        })
    }

    fn sent(&self, id: &str) -> bool {
        self.queue.iter().any(|o| o.element_id() == id && self.inflight.contains(o.op_id()))
    }

    /// Insert after `after` (None = at the start). Returns the new element id.
    pub fn insert(&mut self, after: Option<&str>, fields: ElementFields, id: Option<String>) -> Result<String, KeyError> {
        let id = id.unwrap_or_else(|| (self.new_id)());
        let key = Self::key_after(&self.elements(), after)?;
        let op_id = self.op_id();
        self.queue.push(ScriptOp::Insert { op_id, element_id: id.clone(), sort_key: key, fields });
        Ok(id)
    }

    pub fn edit(&mut self, id: &str, content: Option<String>, attrs: Option<AttrFields>) {
        if let Some(i) = self.open("insert", id) {
            // Not on the server yet: fold the edit into the insert.
            if let ScriptOp::Insert { fields, .. } = &mut self.queue[i] {
                let mut f = fields.clone().with_attrs(attrs.as_ref());
                if let Some(c) = content {
                    f.content = c;
                }
                *fields = f;
            }
        } else if let Some(i) = self.open("edit", id) {
            if let ScriptOp::Edit { content: c, attrs: a, .. } = &mut self.queue[i] {
                if content.is_some() {
                    *c = content;
                }
                if let Some(new) = attrs {
                    *a = Some(a.take().unwrap_or_default().merged(new));
                }
            }
        } else {
            let b = self.base.get(id).cloned();
            if b.is_none() && !self.sent(id) {
                return;
            }
            let base_content = self.queued_text(id).or_else(|| b.as_ref().map(|b| b.fields.content.clone()));
            let op_id = self.op_id();
            self.queue.push(ScriptOp::Edit { op_id, element_id: id.into(), base_rev: b.map_or(0, |b| b.rev), base_content, content, attrs });
        }
    }

    /// Move `id` to just after `after` (None = to the start).
    pub fn move_after(&mut self, id: &str, after: Option<&str>) -> Result<(), KeyError> {
        let els: Vec<SyncElement> = self.elements().into_iter().filter(|e| e.id != id).collect();
        let key = Self::key_after(&els, after)?;
        if let Some(i) = self.open("insert", id) {
            if let ScriptOp::Insert { sort_key, .. } = &mut self.queue[i] {
                *sort_key = key;
            }
        } else {
            let inflight = &self.inflight;
            self.queue.retain(|o| !(matches!(o, ScriptOp::Move { .. }) && o.element_id() == id && !inflight.contains(o.op_id())));
            let op_id = self.op_id();
            self.queue.push(ScriptOp::Move { op_id, element_id: id.into(), sort_key: key });
        }
        Ok(())
    }

    pub fn delete(&mut self, id: &str) {
        let b = self.base.get(id).map(|b| b.rev);
        let sent = self.sent(id);
        let local_only = self.open("insert", id).is_some();
        if !local_only && b.is_none() && !sent {
            return;
        }
        let inflight = &self.inflight;
        self.queue.retain(|o| o.element_id() != id || inflight.contains(o.op_id()));
        if !local_only {
            let op_id = self.op_id();
            self.queue.push(ScriptOp::Delete { op_id, element_id: id.into(), base_rev: if sent { -1 } else { b.unwrap_or(0) } });
        }
    }

    /// The ops to send now. A delete still waiting for a revision goes once
    /// nothing earlier for its element is in the same batch.
    fn outgoing(&mut self) -> Vec<ScriptOp> {
        let mut out = Vec::new();
        let mut touched = HashSet::new();
        for o in self.queue.iter_mut() {
            if let ScriptOp::Delete { element_id, base_rev, .. } = o {
                if *base_rev < 0 {
                    if touched.contains(element_id.as_str()) {
                        break;
                    }
                    *base_rev = self.base.get(element_id.as_str()).map_or(0, |b| b.rev);
                }
            }
            touched.insert(o.element_id().to_string());
            out.push(o.clone());
        }
        out
    }

    fn apply(&mut self, rows: &[LoggedOp]) {
        let fresh: Vec<LoggedOp> = rows.iter().filter(|r| r.seq > self.head).cloned().collect();
        if fresh.is_empty() {
            return;
        }
        replay(&mut self.base, &fresh);
        self.head = self.head.max(fresh.iter().map(|r| r.seq).max().unwrap_or(0));
    }

    /// Send the queue and catch up. Safe to call any time; errors when offline,
    /// and the queue is kept.
    pub async fn sync<T: SyncTransport>(&mut self, t: &T) -> Result<(), T::Error> {
        if self.head == 0 && self.base.is_empty() {
            let first = t.pull(0).await?;
            if let Some(snap) = first.snapshot {
                self.base = snap.into_iter().map(|e| (e.id.clone(), e)).collect();
            }
            self.head = first.head;
        }
        if self.queue.is_empty() {
            return self.catch_up(t).await;
        }
        let sent = self.outgoing();
        for o in &sent {
            self.inflight.insert(o.op_id().to_string());
        }
        let res = t.push(PushBody { client_id: self.client_id.clone(), ops: sent.clone(), since: self.head }).await;
        for o in &sent {
            self.inflight.remove(o.op_id());
        }
        let res = res?;
        self.apply(&res.ops);
        let answered: HashSet<&str> = res.results.iter().map(|r| r.op_id.as_str()).collect();
        self.queue.retain(|o| !answered.contains(o.op_id()));
        self.conflicts.extend(res.results.iter().filter(|r| matches!(r.status, OpStatus::Conflict | OpStatus::Rejected)).cloned());
        if res.more {
            self.catch_up(t).await?;
        }
        Ok(())
    }

    async fn catch_up<T: SyncTransport>(&mut self, t: &T) -> Result<(), T::Error> {
        loop {
            let res = t.pull(self.head).await?;
            self.apply(&res.ops);
            if !res.more {
                self.head = self.head.max(res.head);
                return Ok(());
            }
        }
    }
}

impl AttrFields {
    /// `{ ...self, ...other }`
    pub fn merged(mut self, o: AttrFields) -> Self {
        if o.element_type.is_some() { self.element_type = o.element_type; }
        if o.scene_number.is_some() { self.scene_number = o.scene_number; }
        if o.is_omitted.is_some() { self.is_omitted = o.is_omitted; }
        if o.is_revised.is_some() { self.is_revised = o.is_revised; }
        if o.revision_color.is_some() { self.revision_color = o.revision_color; }
        if o.metadata.is_some() { self.metadata = o.metadata; }
        self
    }
}
