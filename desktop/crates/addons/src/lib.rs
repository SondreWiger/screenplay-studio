//! Add-ons: integrations and tools anyone can build (see ADDONS.md).
//!
//! An add-on is a folder with `northem-addon.json` and a web page (`main`). It
//! runs in its own webview with no access to the app, the disk or the network,
//! except what its manifest asks for and the user grants. It talks to the app
//! only through `northem.addon.*` messages, each checked here against the
//! granted permissions. Pro tools are never reachable from an add-on.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

pub const MANIFEST_FILE: &str = "northem-addon.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Permission {
    /// Read the open document (script, board or page).
    ReadDocument,
    /// Change the open document. Every change goes through sync like a person's edit.
    WriteDocument,
    /// Send and receive Flow items (the shelf and drops).
    Flow,
    /// Fetch from the hosts listed in `hosts`, and only those.
    Network,
    /// Show notifications.
    Notify,
    /// Save to and open from files the user picks in a dialog.
    UserFiles,
}

impl Permission {
    pub fn describe(self) -> &'static str {
        match self {
            Permission::ReadDocument => "Read the document you have open",
            Permission::WriteDocument => "Change the document you have open",
            Permission::Flow => "Send and receive items between Northem apps",
            Permission::Network => "Connect to the internet addresses listed",
            Permission::Notify => "Show notifications",
            Permission::UserFiles => "Open and save files you choose",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostApp {
    Sps,
    Cinderra,
    Graphite,
}

/// Where an add-on shows up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Contribution {
    /// A panel beside the document.
    Panel { title: String },
    /// A command in the command palette and menus.
    Command { id: String, title: String },
    /// An exporter (File > Export).
    Exporter { id: String, title: String, extension: String },
    /// An importer (File > Import).
    Importer { id: String, title: String, extensions: Vec<String> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    /// Reverse-DNS id, e.g. `com.example.fdx-tools`.
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    /// SPDX licence of the add-on itself. Add-ons may use any licence.
    pub license: String,
    pub apps: Vec<HostApp>,
    /// The add-on's page, relative to its folder.
    pub main: String,
    #[serde(default)]
    pub permissions: BTreeSet<Permission>,
    /// With `network`: the only hosts it may reach (`api.example.com`).
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default)]
    pub contributes: Vec<Contribution>,
    /// The lowest add-on API version it needs.
    #[serde(default = "one")]
    pub api: u32,
}

fn one() -> u32 {
    1
}

pub const API_VERSION: u32 = 1;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ManifestError {
    #[error("not valid JSON: {0}")]
    Json(String),
    #[error("{0}")]
    Invalid(String),
}

fn bad(s: impl Into<String>) -> ManifestError {
    ManifestError::Invalid(s.into())
}

impl Manifest {
    pub fn parse(json: &str) -> Result<Self, ManifestError> {
        let m: Manifest = serde_json::from_str(json).map_err(|e| ManifestError::Json(e.to_string()))?;
        m.check()?;
        Ok(m)
    }

    pub fn check(&self) -> Result<(), ManifestError> {
        let id_ok = self.id.split('.').count() >= 2
            && self.id.split('.').all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'));
        if !id_ok {
            return Err(bad("id must be reverse-DNS in lower case, like com.example.my-addon"));
        }
        if self.id.starts_with("group.northem.") && !self.author.starts_with("Northem") {
            return Err(bad("the group.northem. prefix is reserved"));
        }
        if self.name.trim().is_empty() || self.name.len() > 60 {
            return Err(bad("name must be 1 to 60 characters"));
        }
        if self.apps.is_empty() {
            return Err(bad("list at least one app in apps"));
        }
        if self.main.contains("..") || self.main.starts_with('/') || !self.main.ends_with(".html") {
            return Err(bad("main must be an .html file inside the add-on folder"));
        }
        if self.permissions.contains(&Permission::Network) {
            if self.hosts.is_empty() {
                return Err(bad("network needs the hosts it will reach"));
            }
            if self.hosts.iter().any(|h| h.contains('*') || h.contains('/') || h.contains(':')) {
                return Err(bad("hosts are plain host names, no wildcards, schemes or ports"));
            }
        } else if !self.hosts.is_empty() {
            return Err(bad("hosts without the network permission"));
        }
        if self.permissions.contains(&Permission::WriteDocument) && !self.permissions.contains(&Permission::ReadDocument) {
            return Err(bad("write-document needs read-document"));
        }
        if self.api > API_VERSION {
            return Err(bad(format!("needs add-on API {}, this app has {}", self.api, API_VERSION)));
        }
        Ok(())
    }
}

/// The calls an add-on page can make. Anything else is refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "call", rename_all = "kebab-case")]
pub enum AddonCall {
    GetDocument,
    GetSelection,
    ApplyEdits { edits: serde_json::Value },
    SendFlow { item: serde_json::Value, to: Option<HostApp> },
    ReadShelf,
    Fetch { url: String, method: String },
    Notify { title: String, body: String },
    SaveFile { name: String, contents: String },
    OpenFile { extensions: Vec<String> },
}

impl AddonCall {
    pub fn needs(&self) -> Permission {
        match self {
            AddonCall::GetDocument | AddonCall::GetSelection => Permission::ReadDocument,
            AddonCall::ApplyEdits { .. } => Permission::WriteDocument,
            AddonCall::SendFlow { .. } | AddonCall::ReadShelf => Permission::Flow,
            AddonCall::Fetch { .. } => Permission::Network,
            AddonCall::Notify { .. } => Permission::Notify,
            AddonCall::SaveFile { .. } | AddonCall::OpenFile { .. } => Permission::UserFiles,
        }
    }
}

/// What the user granted an installed add-on (a subset of what it asked for).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Grant {
    pub addon: String,
    pub permissions: BTreeSet<Permission>,
}

pub fn authorize(m: &Manifest, g: &Grant, call: &AddonCall) -> Result<(), String> {
    let need = call.needs();
    if g.addon != m.id || !m.permissions.contains(&need) || !g.permissions.contains(&need) {
        return Err(format!("{} has not been allowed to: {}", m.name, need.describe().to_lowercase()));
    }
    if let AddonCall::Fetch { url, .. } = call {
        let host = url.strip_prefix("https://").and_then(|r| r.split(['/', '?', '#']).next()).unwrap_or("");
        if !m.hosts.iter().any(|h| h == host) {
            return Err(format!("{} may not connect to {}", m.name, if host.is_empty() { "that address (https only)" } else { host }));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const OK: &str = r#"{
      "id": "com.example.fdx-tools", "name": "FDX tools", "version": "1.0.0", "author": "Ada",
      "description": "Extra Final Draft export options", "license": "MIT", "apps": ["sps"], "main": "index.html",
      "permissions": ["read-document", "network"], "hosts": ["api.example.com"],
      "contributes": [{ "kind": "exporter", "id": "fdx-plus", "title": "Final Draft (extended)", "extension": "fdx" }]
    }"#;

    #[test]
    fn parses_and_authorizes() {
        let m = Manifest::parse(OK).unwrap();
        let g = Grant { addon: m.id.clone(), permissions: [Permission::ReadDocument, Permission::Network].into() };
        assert!(authorize(&m, &g, &AddonCall::GetDocument).is_ok());
        assert!(authorize(&m, &g, &AddonCall::Fetch { url: "https://api.example.com/v1".into(), method: "GET".into() }).is_ok());
        assert!(authorize(&m, &g, &AddonCall::Fetch { url: "https://evil.example/".into(), method: "GET".into() }).is_err());
        assert!(authorize(&m, &g, &AddonCall::Fetch { url: "http://api.example.com/".into(), method: "GET".into() }).is_err());
        assert!(authorize(&m, &g, &AddonCall::ApplyEdits { edits: serde_json::json!([]) }).is_err());
        // Granted less than it asked for: the grant wins.
        let g2 = Grant { addon: m.id.clone(), permissions: [Permission::ReadDocument].into() };
        assert!(authorize(&m, &g2, &AddonCall::Fetch { url: "https://api.example.com/".into(), method: "GET".into() }).is_err());
    }

    #[test]
    fn refuses_bad_manifests() {
        let with = |k: &str, v: &str| OK.replacen(k, v, 1);
        assert!(Manifest::parse(&with("\"index.html\"", "\"../x.html\"")).is_err());
        assert!(Manifest::parse(&with("[\"api.example.com\"]", "[\"*.example.com\"]")).is_err());
        assert!(Manifest::parse(&with("com.example.fdx-tools", "FDX")).is_err());
        assert!(Manifest::parse(&with("com.example.fdx-tools", "group.northem.fake")).is_err());
    }
}
