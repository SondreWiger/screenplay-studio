//! The wire types of the script op log (`src/lib/sync/ops.ts`). JSON field names
//! and optional-field behaviour match the TypeScript exactly, so a desktop
//! client and the server read each other without translation.

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

/// `null` and "absent" are different for `scene_number`: null clears it.
fn double_opt<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Ok(Some(Option::deserialize(d)?))
}

/// The fields of an element that sync. Everything else is server-owned.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct ElementFields {
    pub element_type: String,
    pub content: String,
    #[serde(default, deserialize_with = "double_opt", skip_serializing_if = "Option::is_none")]
    pub scene_number: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_omitted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_revised: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Map<String, Value>>,
}

/// Attribute changes carried by an edit. Present fields win (last write wins).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct AttrFields {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element_type: Option<String>,
    #[serde(default, deserialize_with = "double_opt", skip_serializing_if = "Option::is_none")]
    pub scene_number: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_omitted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_revised: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metadata: Option<Map<String, Value>>,
}

impl ElementFields {
    /// `{ ...fields, ...attrs }`
    pub fn with_attrs(mut self, a: Option<&AttrFields>) -> Self {
        if let Some(a) = a {
            if let Some(v) = &a.element_type { self.element_type = v.clone(); }
            if let Some(v) = &a.scene_number { self.scene_number = Some(v.clone()); }
            if let Some(v) = a.is_omitted { self.is_omitted = Some(v); }
            if let Some(v) = a.is_revised { self.is_revised = Some(v); }
            if let Some(v) = &a.revision_color { self.revision_color = Some(v.clone()); }
            if let Some(v) = &a.metadata { self.metadata = Some(v.clone()); }
        }
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ScriptOp {
    Insert { op_id: String, element_id: String, sort_key: String, fields: ElementFields },
    Edit {
        op_id: String,
        element_id: String,
        /// The element revision the device's text is based on. -1 never leaves a device.
        base_rev: i64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        base_content: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        content: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attrs: Option<AttrFields>,
    },
    Move { op_id: String, element_id: String, sort_key: String },
    Delete { op_id: String, element_id: String, base_rev: i64 },
}

impl ScriptOp {
    pub fn op_id(&self) -> &str {
        match self {
            ScriptOp::Insert { op_id, .. } | ScriptOp::Edit { op_id, .. } | ScriptOp::Move { op_id, .. } | ScriptOp::Delete { op_id, .. } => op_id,
        }
    }
    pub fn element_id(&self) -> &str {
        match self {
            ScriptOp::Insert { element_id, .. }
            | ScriptOp::Edit { element_id, .. }
            | ScriptOp::Move { element_id, .. }
            | ScriptOp::Delete { element_id, .. } => element_id,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OpStatus {
    Applied,
    Merged,
    Conflict,
    Noop,
    Rejected,
}

/// The server's state of one element.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SyncElement {
    #[serde(flatten)]
    pub fields: ElementFields,
    pub id: String,
    pub sort_key: String,
    pub rev: i64,
}

/// A deleted element, kept so a late edit can bring its words back.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tombstone {
    pub id: String,
    pub rev: i64,
    pub sort_key: String,
    pub fields: ElementFields,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictKind {
    Text,
    DeletedElsewhere,
    EditedElsewhere,
}

/// Stored on an element's `metadata.sync_conflict` when sync kept two versions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SyncConflictMark {
    pub kind: ConflictKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub of: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
    pub at_seq: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OpResult {
    pub op_id: String,
    pub status: OpStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conflict_element_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LogKind {
    Insert,
    Edit,
    Move,
    Delete,
    LegacyUpsert,
    LegacyDelete,
    ConflictCopy,
}

/// One row of the log as devices read it. Devices apply `element`, not the raw op.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LoggedOp {
    pub seq: i64,
    pub op_id: String,
    pub kind: LogKind,
    pub element_id: String,
    pub client_id: Option<String>,
    pub user_id: Option<String>,
    pub status: OpStatus,
    pub element: Option<SyncElement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

/// `POST /api/sync/scripts/:id` body.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushBody {
    pub client_id: String,
    pub ops: Vec<ScriptOp>,
    pub since: i64,
}

/// `POST /api/sync/scripts/:id` answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PushResponse {
    pub head: i64,
    pub results: Vec<OpResult>,
    pub ops: Vec<LoggedOp>,
    pub more: bool,
}

/// `GET /api/sync/scripts/:id?since=N` answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PullResponse {
    pub head: i64,
    pub ops: Vec<LoggedOp>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snapshot: Option<Vec<SyncElement>>,
    pub more: bool,
}
