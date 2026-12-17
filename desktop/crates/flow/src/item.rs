//! The one format everything travels in between the three apps.
//!
//! A Flow item says what it is (a scene, a character, a card…), carries plain
//! text and HTML that any app or text field understands, and keeps the source
//! app's native data so a round trip loses nothing. `convert.rs` turns an item
//! into each app's own shape, so a scene dropped on a Cinderra board arrives as
//! a proper card, not a lump of text.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// MIME type on the clipboard and in drag data. Plain text and HTML ride along
/// so dropping into any other program still works.
pub const MIME: &str = "application/x-northem-flow+json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum App {
    Sps,
    Cinderra,
    Graphite,
}

impl App {
    pub const ALL: [App; 3] = [App::Sps, App::Cinderra, App::Graphite];
    pub fn key(self) -> &'static str {
        match self {
            App::Sps => "sps",
            App::Cinderra => "cinderra",
            App::Graphite => "graphite",
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            App::Sps => "Screenplay Studio",
            App::Cinderra => "Cinderra",
            App::Graphite => "Graphite",
        }
    }
    /// URL scheme that opens the app (registered by the desktop shell).
    pub fn scheme(self) -> &'static str {
        match self {
            App::Sps => "screenplaystudio",
            App::Cinderra => "cinderra",
            App::Graphite => "graphite",
        }
    }
    pub fn parse(s: &str) -> Option<App> {
        App::ALL.into_iter().find(|a| a.key() == s)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FlowKind {
    /// A scene: heading plus its elements (SPS).
    Scene,
    /// Any run of script elements (SPS).
    Elements,
    /// A character, with description and traits.
    Character,
    /// A location.
    Location,
    /// A note or text card (Cinderra) or a block range (Graphite).
    Note,
    /// A whole page (Graphite) or board (Cinderra), by reference.
    Page,
    Image,
    Link,
    Task,
    /// Anything else: plain text.
    Text,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FlowSource {
    pub app: App,
    /// Project, board or page id in the source app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub doc_id: Option<String>,
    /// Element, card or block id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item_id: Option<String>,
    /// A link back to it on the web.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// One line of a script, as it travels.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScriptLine {
    pub element_type: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FlowItem {
    pub id: String,
    pub kind: FlowKind,
    pub title: String,
    /// Plain text, always present.
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub html: Option<String>,
    /// Script lines, for scenes and element runs.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<ScriptLine>,
    /// Image or link URL (https or a local file path from the shared cache).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Extra fields (character traits, colours, tags…).
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub props: Map<String, Value>,
    pub source: FlowSource,
    /// The source app's own JSON, untouched, so a round trip is lossless.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native: Option<Value>,
    /// Unix milliseconds.
    pub created_at: i64,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

impl FlowItem {
    pub fn new(kind: FlowKind, title: impl Into<String>, text: impl Into<String>, source: FlowSource) -> Self {
        FlowItem {
            id: uuid::Uuid::new_v4().to_string(),
            kind,
            title: title.into(),
            text: text.into(),
            html: None,
            lines: vec![],
            url: None,
            props: Map::new(),
            source,
            native: None,
            created_at: now_ms(),
        }
    }

    /// Keeps what an item may carry sane before it crosses into another app.
    pub fn validate(&self) -> Result<(), &'static str> {
        const MAX: usize = 2_000_000;
        if self.text.len() + self.html.as_ref().map_or(0, String::len) > MAX {
            return Err("too large");
        }
        if self.lines.len() > 20_000 {
            return Err("too many lines");
        }
        if let Some(u) = &self.url {
            let ok = u.starts_with("https://") || u.starts_with("http://") || u.starts_with("file://") || u.starts_with("data:image/");
            if !ok {
                return Err("unsupported url");
            }
        }
        Ok(())
    }
}
