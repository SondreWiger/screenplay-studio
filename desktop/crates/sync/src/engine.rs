//! Applies script operations to a script's state (`src/lib/sync/engine.ts`).
//! Pure: no I/O. The desktop uses it to replay the log and to merge locally
//! between its own windows; the rules are the server's, line for line.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::keys::{compare_keys, is_valid_key, key_between};
use crate::merge::{merge3, MergeResult};
use crate::ops::*;

#[derive(Debug, Clone, Default)]
pub struct ScriptState {
    pub head: i64,
    pub elements: HashMap<String, SyncElement>,
    pub tombstones: HashMap<String, Tombstone>,
    /// op_ids already in the log.
    pub seen: HashSet<String>,
}

pub struct ApplyContext<'a> {
    pub client_id: Option<String>,
    pub user_id: Option<String>,
    /// Makes ids for conflict copies. Injected so tests are deterministic.
    pub new_id: &'a mut dyn FnMut() -> String,
}

#[derive(Debug, Default)]
pub struct ApplyOutcome {
    pub results: Vec<OpResult>,
    pub logged: Vec<LoggedOp>,
    pub upserts: HashMap<String, SyncElement>,
    pub deletes: HashMap<String, Tombstone>,
}

const MAX_CONTENT: usize = 20_000;

/// JS `string.length`: UTF-16 units, so the limit is the server's limit.
fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn valid_type(t: &str) -> bool {
    (2..=40).contains(&t.len()) && t.bytes().all(|c| c.is_ascii_lowercase() || c == b'_')
}

fn validate(op: &ScriptOp) -> Option<&'static str> {
    if op.op_id().is_empty() {
        return Some("op_id missing");
    }
    if op.element_id().is_empty() {
        return Some("element_id missing");
    }
    match op {
        ScriptOp::Insert { sort_key, fields, .. } => {
            if !is_valid_key(sort_key) {
                Some("bad sort_key")
            } else if !valid_type(&fields.element_type) {
                Some("bad element_type")
            } else if js_len(&fields.content) > MAX_CONTENT {
                Some("bad content")
            } else {
                None
            }
        }
        ScriptOp::Edit { base_rev, content, attrs, .. } => {
            if *base_rev < 0 {
                Some("bad base_rev")
            } else if content.as_deref().is_some_and(|c| js_len(c) > MAX_CONTENT) {
                Some("bad content")
            } else if attrs.as_ref().and_then(|a| a.element_type.as_deref()).is_some_and(|t| !valid_type(t)) {
                Some("bad element_type")
            } else if content.is_none() && attrs.is_none() {
                Some("empty edit")
            } else {
                None
            }
        }
        ScriptOp::Move { sort_key, .. } => (!is_valid_key(sort_key)).then_some("bad sort_key"),
        ScriptOp::Delete { base_rev, .. } => (*base_rev < 0).then_some("bad base_rev"),
    }
}

fn mark(mut el: SyncElement, m: SyncConflictMark) -> SyncElement {
    let meta = el.fields.metadata.get_or_insert_with(Default::default);
    meta.insert("sync_conflict".into(), serde_json::to_value(m).expect("serialisable"));
    el
}

fn next_key_after(state: &ScriptState, el: &SyncElement) -> Option<String> {
    let mut best: Option<&str> = None;
    for e in state.elements.values() {
        if compare_keys(&e.sort_key, &el.sort_key).is_gt() && best.is_none_or(|b| compare_keys(&e.sort_key, b).is_lt()) {
            best = Some(&e.sort_key);
        }
    }
    best.map(str::to_owned)
}

fn result(op_id: &str, status: OpStatus, reason: Option<&str>, seq: Option<i64>) -> OpResult {
    OpResult { op_id: op_id.into(), status, seq, reason: reason.map(Into::into), conflict_element_id: None }
}

pub fn apply_ops(state: &mut ScriptState, ops: &[ScriptOp], ctx: &mut ApplyContext) -> ApplyOutcome {
    let mut out = ApplyOutcome::default();
    let cm = |kind, of: Option<String>, at_seq, ctx: &ApplyContext| SyncConflictMark {
        kind,
        of,
        client_id: ctx.client_id.clone(),
        user_id: ctx.user_id.clone(),
        at_seq,
    };

    macro_rules! log {
        ($op_id:expr, $kind:expr, $eid:expr, $status:expr, $el:expr) => {{
            state.head += 1;
            out.logged.push(LoggedOp {
                seq: state.head,
                op_id: $op_id.to_string(),
                kind: $kind,
                element_id: $eid.to_string(),
                client_id: ctx.client_id.clone(),
                user_id: ctx.user_id.clone(),
                status: $status,
                element: $el,
                created_at: None,
            });
            state.head
        }};
    }
    macro_rules! put {
        ($el:expr) => {{
            let el: SyncElement = $el;
            state.tombstones.remove(&el.id);
            out.deletes.remove(&el.id);
            out.upserts.insert(el.id.clone(), el.clone());
            state.elements.insert(el.id.clone(), el);
        }};
    }

    for op in ops {
        if let Some(bad) = validate(op) {
            out.results.push(result(op.op_id(), OpStatus::Rejected, Some(bad), None));
            continue;
        }
        let op_id = op.op_id();
        if !state.seen.insert(op_id.to_string()) {
            out.results.push(result(op_id, OpStatus::Noop, Some("duplicate"), None));
            continue;
        }
        let cur = state.elements.get(op.element_id()).cloned();
        let dead = state.tombstones.get(op.element_id()).cloned();

        match op {
            ScriptOp::Insert { element_id, sort_key, fields, .. } => {
                if cur.is_some() || dead.is_some() {
                    out.results.push(result(op_id, OpStatus::Noop, Some("exists"), None));
                    continue;
                }
                let el = SyncElement { fields: fields.clone(), id: element_id.clone(), sort_key: sort_key.clone(), rev: state.head + 1 };
                put!(el.clone());
                let seq = log!(op_id, LogKind::Insert, element_id, OpStatus::Applied, Some(el));
                out.results.push(result(op_id, OpStatus::Applied, None, Some(seq)));
            }
            ScriptOp::Move { sort_key, .. } => {
                let Some(cur) = cur else {
                    out.results.push(result(op_id, OpStatus::Noop, Some("deleted"), None));
                    continue;
                };
                let el = SyncElement { sort_key: sort_key.clone(), rev: state.head + 1, ..cur };
                put!(el.clone());
                let seq = log!(op_id, LogKind::Move, el.id, OpStatus::Applied, Some(el));
                out.results.push(result(op_id, OpStatus::Applied, None, Some(seq)));
            }
            ScriptOp::Delete { base_rev, .. } => {
                let Some(cur) = cur else {
                    out.results.push(result(op_id, OpStatus::Noop, Some("deleted"), None));
                    continue;
                };
                if cur.rev > *base_rev {
                    // Changed after this device last saw it. Keep their words.
                    let at = state.head + 1;
                    let el = mark(SyncElement { rev: at, ..cur }, cm(ConflictKind::EditedElsewhere, None, at, ctx));
                    put!(el.clone());
                    let seq = log!(op_id, LogKind::Delete, el.id, OpStatus::Conflict, Some(el));
                    out.results.push(result(op_id, OpStatus::Conflict, Some("edited since"), Some(seq)));
                    continue;
                }
                state.elements.remove(&cur.id);
                let tomb = Tombstone { id: cur.id.clone(), rev: state.head + 1, sort_key: cur.sort_key.clone(), fields: cur.fields.clone() };
                state.tombstones.insert(cur.id.clone(), tomb.clone());
                out.upserts.remove(&cur.id);
                out.deletes.insert(cur.id.clone(), tomb);
                let seq = log!(op_id, LogKind::Delete, cur.id, OpStatus::Applied, None);
                out.results.push(result(op_id, OpStatus::Applied, None, Some(seq)));
            }
            ScriptOp::Edit { base_rev, base_content, content: new_content, attrs, .. } => {
                let seq_next = state.head + 1;
                let el = match (cur, dead) {
                    (None, None) => {
                        out.results.push(result(op_id, OpStatus::Rejected, Some("unknown element"), None));
                        continue;
                    }
                    (None, Some(dead)) => {
                        // Deleted elsewhere, edited here: bring it back with the edit.
                        let mut fields = dead.fields.clone().with_attrs(attrs.as_ref());
                        fields.content = new_content.clone().unwrap_or(dead.fields.content.clone());
                        let revived = mark(
                            SyncElement { fields, id: dead.id.clone(), sort_key: dead.sort_key.clone(), rev: seq_next },
                            cm(ConflictKind::DeletedElsewhere, None, seq_next, ctx),
                        );
                        put!(revived.clone());
                        let seq = log!(op_id, LogKind::Edit, revived.id, OpStatus::Conflict, Some(revived));
                        out.results.push(result(op_id, OpStatus::Conflict, Some("deleted elsewhere"), Some(seq)));
                        continue;
                    }
                    (Some(cur), _) => cur,
                };
                let mut content = el.fields.content.clone();
                let mut status = OpStatus::Applied;
                let mut copy: Option<SyncElement> = None;
                match new_content {
                    Some(nc) if *nc != el.fields.content => {
                        if el.rev <= *base_rev {
                            content = nc.clone();
                        } else if let Some(bc) = base_content {
                            match merge3(bc, &el.fields.content, nc) {
                                MergeResult::Clean(t) => {
                                    content = t;
                                    status = OpStatus::Merged;
                                }
                                MergeResult::Conflict { .. } => status = OpStatus::Conflict,
                            }
                        } else {
                            status = OpStatus::Conflict;
                        }
                        if status == OpStatus::Conflict {
                            let mut f = el.fields.clone().with_attrs(attrs.as_ref());
                            f.content = nc.clone();
                            let id = (ctx.new_id)();
                            let key = key_between(Some(&el.sort_key), next_key_after(state, &el).as_deref()).expect("ordered keys");
                            copy = Some(mark(SyncElement { fields: f, id, sort_key: key, rev: 0 }, cm(ConflictKind::Text, Some(el.id.clone()), seq_next, ctx)));
                        }
                    }
                    Some(_) if el.rev > *base_rev => status = OpStatus::Merged, // same text on both sides
                    _ => {}
                }
                let fields = if status == OpStatus::Conflict { el.fields.clone() } else { el.fields.clone().with_attrs(attrs.as_ref()) };
                let mut next = SyncElement { fields: ElementFields { content, ..fields }, rev: seq_next, ..el };
                if let Some(c) = &copy {
                    next = mark(next, cm(ConflictKind::Text, Some(c.id.clone()), seq_next, ctx));
                }
                put!(next.clone());
                let seq = log!(op_id, LogKind::Edit, next.id, status, Some(next));
                let mut res = result(op_id, status, None, Some(seq));
                if let Some(c) = copy {
                    let c = SyncElement { rev: state.head + 1, ..c };
                    put!(c.clone());
                    log!(format!("{op_id}:copy"), LogKind::ConflictCopy, c.id, OpStatus::Conflict, Some(c.clone()));
                    res.conflict_element_id = Some(c.id);
                }
                out.results.push(res);
            }
        }
    }
    out
}

/// Replay log rows onto a device's local copy: what every client does after a pull.
pub fn replay(elements: &mut HashMap<String, SyncElement>, rows: &[LoggedOp]) {
    let mut rows: Vec<&LoggedOp> = rows.iter().collect();
    rows.sort_by_key(|r| r.seq);
    for r in rows {
        match &r.element {
            Some(el) => {
                elements.insert(r.element_id.clone(), el.clone());
            }
            None => {
                elements.remove(&r.element_id);
            }
        }
    }
}

/// Elements in script order: sort key, ties broken by id.
pub fn ordered<'a>(elements: impl IntoIterator<Item = &'a SyncElement>) -> Vec<SyncElement> {
    let mut v: Vec<SyncElement> = elements.into_iter().cloned().collect();
    v.sort_by(|a, b| compare_keys(&a.sort_key, &b.sort_key).then_with(|| a.id.as_bytes().cmp(b.id.as_bytes())));
    v
}

/// Whether an element carries a sync conflict marker the writer should resolve.
pub fn conflict_mark(el: &SyncElement) -> Option<SyncConflictMark> {
    el.fields.metadata.as_ref()?.get("sync_conflict").cloned().and_then(|v: Value| serde_json::from_value(v).ok())
}
