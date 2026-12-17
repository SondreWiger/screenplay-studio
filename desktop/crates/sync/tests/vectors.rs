//! Holds the Rust client to the fixture the web, iOS and Android clients share.

use northem_sync::*;
use serde_json::{json, Value};

fn vectors() -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/sync-vectors.json");
    serde_json::from_str(&std::fs::read_to_string(path).expect("docs/sync-vectors.json")).unwrap()
}

fn opt(v: &Value) -> Option<&str> { v.as_str() }

#[test]
fn sort_keys_match() {
    let v = vectors();
    let between = v["between"].as_array().unwrap();
    assert!(between.len() > 100);
    for row in between {
        let got = key_between(opt(&row[0]), opt(&row[1])).unwrap();
        assert_eq!(got, row[2].as_str().unwrap(), "between {:?} and {:?}", row[0], row[1]);
    }
    for row in v["many"].as_array().unwrap() {
        let n = row[2].as_u64().unwrap() as usize;
        let want: Vec<String> = serde_json::from_value(row[3].clone()).unwrap();
        assert_eq!(keys_between(opt(&row[0]), opt(&row[1]), n).unwrap(), want);
    }
}

#[test]
fn legacy_keys_match() {
    for row in vectors()["legacy"].as_array().unwrap() {
        assert_eq!(legacy_sort_key(row[0].as_f64().unwrap()), row[1].as_str().unwrap(), "legacy {}", row[0]);
    }
}

#[test]
fn server_answer_decodes_and_round_trips() {
    let v = vectors();
    let push: PushResponse = serde_json::from_value(v["push"].clone()).unwrap();
    assert_eq!(serde_json::to_value(&push).unwrap(), v["push"]);
}

/// The scenario `tests/sync/vectors.test.ts` runs, through the Rust engine:
/// every op status, a three-way conflict copy, a guarded delete.
#[test]
fn engine_reproduces_the_server_answer() {
    let mut state = ScriptState::default();
    let mut n = 0;
    let mut new_id = move || { n += 1; format!("00000000-0000-4000-8000-{n:012}") };
    let mut ctx = ApplyContext { client_id: Some("ios-test".into()), user_id: Some("u1".into()), new_id: &mut new_id };
    let ops = |j: Value| -> Vec<ScriptOp> { serde_json::from_value(j).unwrap() };
    apply_ops(&mut state, &ops(json!([
        { "kind": "insert", "op_id": "a", "element_id": "e1", "sort_key": "V", "fields": { "element_type": "scene_heading", "content": "INT. CAFE - DAY", "scene_number": "12A" } },
        { "kind": "insert", "op_id": "b", "element_id": "e2", "sort_key": "k", "fields": { "element_type": "dialogue", "content": "I never liked masks." } }
    ])), &mut ctx);
    apply_ops(&mut state, &ops(json!([{ "kind": "edit", "op_id": "c", "element_id": "e2", "base_rev": 2, "content": "I always liked masks." }])), &mut ctx);
    let res = apply_ops(&mut state, &ops(json!([
        { "kind": "edit", "op_id": "d", "element_id": "e2", "base_rev": 2, "base_content": "I never liked masks.", "content": "I secretly liked masks." },
        { "kind": "move", "op_id": "e", "element_id": "e1", "sort_key": "x" },
        { "kind": "delete", "op_id": "f", "element_id": "e1", "base_rev": 5 },
        { "kind": "edit", "op_id": "a", "element_id": "e1", "base_rev": 0, "content": "dup" },
        { "kind": "move", "op_id": "g", "element_id": "e9", "sort_key": "bad0" }
    ])), &mut ctx);
    let got = PushResponse { head: state.head, results: res.results, ops: res.logged, more: false };
    assert_eq!(serde_json::to_value(&got).unwrap(), vectors()["push"]);
}
