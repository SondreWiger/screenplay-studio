//! Each app's own shape for a Flow item. The rule: what lands should look like
//! it was made in the app it landed in.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::item::{FlowItem, FlowKind, ScriptLine};

pub fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// Script lines as Fountain, which every screenwriting app and any text field
/// can read. This is what a scene becomes on the plain-text clipboard.
pub fn fountain(lines: &[ScriptLine]) -> String {
    let mut out = String::new();
    for l in lines {
        let t = l.content.trim();
        let block = match l.element_type.as_str() {
            "scene_heading" => {
                let up = t.to_uppercase();
                if ["INT", "EXT", "EST", "I/E", "INT./EXT"].iter().any(|p| up.starts_with(p)) { up } else { format!(".{up}") }
            }
            "character" => t.to_uppercase(),
            "transition" => format!("> {}", t.to_uppercase()),
            "parenthetical" => if t.starts_with('(') { t.into() } else { format!("({t})") },
            "shot" => t.to_uppercase(),
            "centered" => format!("> {t} <"),
            _ => t.into(),
        };
        let tight = matches!(l.element_type.as_str(), "dialogue" | "parenthetical");
        if !out.is_empty() {
            out.push_str(if tight { "\n" } else { "\n\n" });
        }
        out.push_str(&block);
    }
    out
}

/// Script lines from plain text pasted or dropped from anywhere: Fountain-ish
/// rules, good enough that a note from Cinderra becomes sensible script.
pub fn lines_from_text(text: &str) -> Vec<ScriptLine> {
    let mut out = Vec::new();
    for para in text.split("\n\n").map(str::trim).filter(|p| !p.is_empty()) {
        let mut rows = para.lines().map(str::trim);
        let first = rows.next().unwrap_or("");
        let up = first.to_uppercase();
        let is_heading = ["INT.", "EXT.", "INT ", "EXT ", "I/E", "EST."].iter().any(|p| up.starts_with(p)) || (first.starts_with('.') && !first.starts_with(".."));
        let rest: Vec<&str> = rows.collect();
        let line = |t: &str, c: &str| ScriptLine { element_type: t.into(), content: c.into() };
        if is_heading {
            out.push(line("scene_heading", up.trim_start_matches('.')));
            if !rest.is_empty() { out.push(line("action", &rest.join(" "))); }
        } else if first == up && first.chars().any(char::is_alphabetic) && first.len() <= 40 && !rest.is_empty() {
            out.push(line("character", first));
            for r in rest {
                if r.starts_with('(') { out.push(line("parenthetical", r)); } else { out.push(line("dialogue", r)); }
            }
        } else if first.starts_with('>') && first.ends_with(':') || (first == up && up.ends_with("TO:")) {
            out.push(line("transition", first.trim_start_matches('>').trim()));
        } else {
            out.push(line("action", &std::iter::once(first).chain(rest).collect::<Vec<_>>().join(" ")));
        }
    }
    out
}

/// What Screenplay Studio does with a drop.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "as", rename_all = "snake_case")]
pub enum SpsDrop {
    /// Insert into the script at the cursor.
    Lines { lines: Vec<ScriptLine> },
    /// Add to the Characters tool.
    Character { name: String, description: String },
    /// Add to Locations.
    Location { name: String, description: String },
    /// Add to the moodboard / ideas.
    Image { url: String, caption: String },
    /// Add to Ideas.
    Idea { title: String, text: String, url: Option<String> },
}

pub fn to_sps(item: &FlowItem) -> SpsDrop {
    match item.kind {
        FlowKind::Scene | FlowKind::Elements if !item.lines.is_empty() => SpsDrop::Lines { lines: item.lines.clone() },
        FlowKind::Character => SpsDrop::Character { name: item.title.clone(), description: item.text.clone() },
        FlowKind::Location => SpsDrop::Location { name: item.title.clone(), description: item.text.clone() },
        FlowKind::Image => SpsDrop::Image { url: item.url.clone().unwrap_or_default(), caption: item.title.clone() },
        FlowKind::Link | FlowKind::Page | FlowKind::Task => SpsDrop::Idea { title: item.title.clone(), text: item.text.clone(), url: item.url.clone() },
        _ => SpsDrop::Lines { lines: lines_from_text(&item.text) },
    }
}

/// A Cinderra card (`packages/core/src/utils.js` defaults), ready for `addCard`.
pub fn to_cinderra(item: &FlowItem) -> Value {
    match item.kind {
        FlowKind::Image => json!({ "type": "image", "content": { "url": item.url, "title": item.title, "caption": item.text }, "width": 280 }),
        FlowKind::Link | FlowKind::Page => json!({ "type": "link", "content": { "url": item.url, "title": item.title, "description": item.text, "image": "", "favicon": "" }, "width": 280 }),
        FlowKind::Task => {
            let tasks: Vec<Value> = item.text.lines().filter(|l| !l.trim().is_empty()).enumerate()
                .map(|(i, l)| json!({ "id": (i + 1).to_string(), "text": l.trim().trim_start_matches(['-', '*', ' ']).trim_start_matches("[ ]").trim_start_matches("[x]").trim(), "completed": l.contains("[x]") }))
                .collect();
            json!({ "type": "task", "content": { "tasks": tasks }, "width": 280 })
        }
        FlowKind::Scene | FlowKind::Elements => {
            let text = if item.lines.is_empty() { item.text.clone() } else { fountain(&item.lines) };
            json!({ "type": "note", "content": { "text": text, "format": "plain", "title": item.title }, "width": 320, "flow": flow_ref(item) })
        }
        _ => {
            let text = if item.title.is_empty() || item.text.starts_with(&item.title) { item.text.clone() } else { format!("{}\n\n{}", item.title, item.text) };
            json!({ "type": "note", "content": { "text": text, "format": "plain" }, "width": 280, "flow": flow_ref(item) })
        }
    }
}

fn flow_ref(item: &FlowItem) -> Value {
    json!({ "app": item.source.app, "doc_id": item.source.doc_id, "item_id": item.source.item_id, "url": item.source.url })
}

fn block(t: &str, html: String) -> Value {
    json!({ "type": t, "content": { "html": html } })
}

/// Graphite blocks (`src/types/notion.ts`), in order, ready to insert.
pub fn to_graphite(item: &FlowItem) -> Vec<Value> {
    let e = escape_html;
    match item.kind {
        FlowKind::Image => vec![json!({ "type": "image", "content": { "url": item.url, "caption": item.title } })],
        FlowKind::Link | FlowKind::Page => vec![block("paragraph", format!(
            "<a href=\"{}\">{}</a>", e(item.url.as_deref().unwrap_or("")), e(if item.title.is_empty() { item.url.as_deref().unwrap_or("") } else { &item.title })))],
        FlowKind::Task => item.text.lines().filter(|l| !l.trim().is_empty())
            .map(|l| json!({ "type": "to_do", "content": { "html": e(l.trim().trim_start_matches(['-', '*', ' ']).trim_start_matches("[ ]").trim_start_matches("[x]").trim()), "checked": l.contains("[x]") } }))
            .collect(),
        FlowKind::Scene | FlowKind::Elements if !item.lines.is_empty() => {
            let mut out = Vec::new();
            let mut speaker: Option<String> = None;
            for l in &item.lines {
                let c = e(l.content.trim());
                match l.element_type.as_str() {
                    "scene_heading" => out.push(block("heading_3", c.to_uppercase())),
                    "character" => speaker = Some(c.to_uppercase()),
                    "parenthetical" => {}
                    "dialogue" => out.push(block("quote", match speaker.take() { Some(s) => format!("<b>{s}</b> {c}"), None => c })),
                    "transition" => out.push(block("paragraph", format!("<i>{}</i>", c.to_uppercase()))),
                    _ => out.push(block("paragraph", c)),
                }
            }
            out
        }
        FlowKind::Character | FlowKind::Location => {
            let mut out = vec![block("heading_2", e(&item.title))];
            out.extend(item.text.split("\n\n").filter(|p| !p.trim().is_empty()).map(|p| block("paragraph", e(p.trim()))));
            for (k, v) in &item.props {
                let v = v.as_str().map(str::to_owned).unwrap_or_else(|| v.to_string());
                out.push(block("bulleted_list_item", format!("<b>{}</b>: {}", e(k), e(&v))));
            }
            out
        }
        _ => {
            if let Some(html) = &item.html {
                return vec![block("paragraph", sanitize_inline(html))];
            }
            let mut out = Vec::new();
            if !item.title.is_empty() && !item.text.starts_with(&item.title) { out.push(block("heading_3", e(&item.title))); }
            out.extend(item.text.split("\n\n").filter(|p| !p.trim().is_empty()).map(|p| block("paragraph", e(p.trim()).replace('\n', "<br>"))));
            out
        }
    }
}

/// Keeps only inline formatting from HTML that came from another app. The
/// receiving editor sanitises again; this is belt and braces.
pub fn sanitize_inline(html: &str) -> String {
    const OK: [&str; 8] = ["b", "strong", "i", "em", "u", "s", "br", "code"];
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let Some(j) = rest[i..].find('>') else { out.push_str(&escape_html(&rest[i..])); return out; };
        let tag = &rest[i + 1..i + j];
        let name = tag.trim_start_matches('/').split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("").to_ascii_lowercase();
        if OK.contains(&name.as_str()) {
            let closing = tag.starts_with('/');
            out.push_str(&format!("<{}{}>", if closing { "/" } else { "" }, name));
        }
        rest = &rest[i + j + 1..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::item::{App, FlowSource};

    fn scene() -> FlowItem {
        let mut it = FlowItem::new(FlowKind::Scene, "12A INT. CAFE - DAY", "", FlowSource { app: App::Sps, doc_id: Some("p1".into()), item_id: Some("e1".into()), url: None });
        it.lines = vec![
            ScriptLine { element_type: "scene_heading".into(), content: "int. cafe - day".into() },
            ScriptLine { element_type: "action".into(), content: "Rain on the windows.".into() },
            ScriptLine { element_type: "character".into(), content: "Mai".into() },
            ScriptLine { element_type: "parenthetical".into(), content: "quiet".into() },
            ScriptLine { element_type: "dialogue".into(), content: "I never liked masks.".into() },
        ];
        it.text = fountain(&it.lines);
        it
    }

    #[test]
    fn scene_to_fountain_and_back() {
        let s = scene();
        assert_eq!(s.text, "INT. CAFE - DAY\n\nRain on the windows.\n\nMAI\n(quiet)\nI never liked masks.");
        let back = lines_from_text(&s.text);
        let types: Vec<&str> = back.iter().map(|l| l.element_type.as_str()).collect();
        assert_eq!(types, ["scene_heading", "action", "character", "parenthetical", "dialogue"]);
    }

    #[test]
    fn scene_lands_natively_everywhere() {
        let s = scene();
        let card = to_cinderra(&s);
        assert_eq!(card["type"], "note");
        assert!(card["content"]["text"].as_str().unwrap().starts_with("INT. CAFE - DAY"));
        let blocks = to_graphite(&s);
        assert_eq!(blocks[0]["type"], "heading_3");
        assert_eq!(blocks.last().unwrap()["content"]["html"], "<b>MAI</b> I never liked masks.");
        assert!(matches!(to_sps(&s), SpsDrop::Lines { lines } if lines.len() == 5));
    }

    #[test]
    fn cinderra_note_becomes_script() {
        let n = FlowItem::new(FlowKind::Note, "", "EXT. HARBOUR - NIGHT\nWaves.\n\nOLA\nWe go now.", FlowSource { app: App::Cinderra, doc_id: None, item_id: None, url: None });
        let SpsDrop::Lines { lines } = to_sps(&n) else { panic!() };
        assert_eq!(lines[0].content, "EXT. HARBOUR - NIGHT");
        assert_eq!(lines[2].element_type, "character");
    }

    #[test]
    fn html_is_escaped_and_trimmed() {
        assert_eq!(sanitize_inline("<b onclick=x>hi</b><script>bad()</script><img src=x>"), "<b>hi</b>bad()");
        let mut c = FlowItem::new(FlowKind::Character, "Mai <3", "Barista.", FlowSource { app: App::Graphite, doc_id: None, item_id: None, url: None });
        c.props.insert("age".into(), json!("34"));
        let b = to_graphite(&c);
        assert_eq!(b[0]["content"]["html"], "Mai &lt;3");
        assert_eq!(b[2]["content"]["html"], "<b>age</b>: 34");
    }
}
