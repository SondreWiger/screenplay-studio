//! Northem Flow: scenes, characters, cards, notes and images moving between
//! Screenplay Studio, Cinderra and Graphite on the desktop. One format
//! (`item`), native landings in each app (`convert`), and a local bus that
//! never loses an item (`bus`).

pub mod bus;
pub mod convert;
pub mod item;

pub use bus::{listen, poke, send, shared_dir, FlowError, Inbox};
pub use convert::{fountain, lines_from_text, to_cinderra, to_graphite, to_sps, SpsDrop};
pub use item::{App, FlowItem, FlowKind, FlowSource, ScriptLine, MIME};
