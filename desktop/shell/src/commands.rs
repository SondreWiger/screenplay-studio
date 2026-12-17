//! What pages can ask the shell for (`window.northemDesktop` in bridge.js).

use northem_flow::{App, FlowItem};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::{apps, Shell};

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn now_s() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// The native shape of `item` for `app`.
pub fn native(app: App, item: &FlowItem) -> Value {
    match app {
        App::Sps => json!({ "sps": northem_flow::to_sps(item) }),
        App::Cinderra => json!({ "cinderra": northem_flow::to_cinderra(item) }),
        App::Graphite => json!({ "graphite": northem_flow::to_graphite(item) }),
    }
}

pub fn delivery(app: App, item: &FlowItem) -> Value {
    json!({ "item": item, "native": native(app, item) })
}

#[tauri::command]
pub fn app_info(shell: State<Shell>, handle: AppHandle) -> Value {
    let spec = apps::spec(shell.app);
    json!({
        "app": shell.app.key(),
        "name": shell.app.label(),
        "version": handle.package_info().version.to_string(),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "origin": spec.origin,
        "shell": "tauri",
        "pro_build": cfg!(feature = "pro"),
        "sandbox": cfg!(feature = "sandbox"),
    })
}

/// Opens (or focuses) another Northem app.
pub fn launch(handle: &AppHandle, app: App) -> R<()> {
    // The URL scheme focuses a running app (single instance) or starts it.
    handle.opener().open_url(format!("{}://open", app.scheme()), None::<&str>).map_err(err)
}

#[tauri::command]
pub fn open_app(handle: AppHandle, app: String) -> R<()> {
    launch(&handle, App::parse(&app).ok_or("unknown app")?)
}

fn stamp(shell: &Shell, mut item: FlowItem) -> FlowItem {
    // The sender is always this app, whatever the page claims.
    item.source.app = shell.app;
    if item.id.is_empty() {
        item.id = uuid_like();
    }
    item
}

fn uuid_like() -> String {
    // Flow ids only need to be unique on this machine.
    let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let h = format!("{n:032x}");
    format!("{}-{}-4{}-8{}-{}", &h[0..8], &h[8..12], &h[13..16], &h[17..20], &h[20..32])
}

/// Sends to another app: into its inbox at once, delivered instantly if it is
/// running, or when it opens. `{ delivered: true }` means it was running.
#[tauri::command]
pub fn flow_send(handle: AppHandle, shell: State<Shell>, to: String, item: FlowItem) -> R<Value> {
    let to = App::parse(&to).ok_or("unknown app")?;
    let item = stamp(&shell, item);
    let running = {
        let inbox = shell.inbox.lock().map_err(err)?;
        northem_flow::send(&inbox, to, &item).map_err(err)?
    };
    // Not running: open it. The item is already safe in its inbox either way,
    // so a launch that fails (app not installed) is not an error.
    let launched = !running && launch(&handle, to).is_ok();
    Ok(json!({ "id": item.id, "delivered": running, "launched": launched }))
}

/// Puts an item on the shared shelf (a drag in progress, or "keep for later").
#[tauri::command]
pub fn flow_put_shelf(shell: State<Shell>, item: FlowItem) -> R<()> {
    let item = stamp(&shell, item);
    shell.inbox.lock().map_err(err)?.put(None, &item).map_err(err)
}

#[tauri::command]
pub fn flow_shelf(shell: State<Shell>, limit: Option<usize>) -> R<Vec<FlowItem>> {
    shell.inbox.lock().map_err(err)?.shelf(limit.unwrap_or(30).min(200)).map_err(err)
}

#[tauri::command]
pub fn flow_take(shell: State<Shell>) -> R<Vec<Value>> {
    let items = shell.inbox.lock().map_err(err)?.take(shell.app).map_err(err)?;
    Ok(items.iter().map(|i| delivery(shell.app, i)).collect())
}

#[tauri::command]
pub fn flow_get(shell: State<Shell>, id: String) -> R<Option<FlowItem>> {
    shell.inbox.lock().map_err(err)?.get(&id).map_err(err)
}

#[tauri::command]
pub fn flow_convert(shell: State<Shell>, item: FlowItem) -> R<Value> {
    item.validate().map_err(err)?;
    Ok(native(shell.app, &item))
}

const PRO_KEY: &str = "pro.token";

#[tauri::command]
pub fn pro_status(shell: State<Shell>) -> northem_licence::ProStatus {
    let token: Option<String> = shell.store.get(PRO_KEY).ok().flatten();
    northem_licence::status(token.as_deref(), apps::spec(shell.app).product, now_s(), cfg!(feature = "sandbox"))
}

/// Stores a fresh entitlement (or clears it with null) and answers the new status.
#[tauri::command]
pub fn pro_set_token(shell: State<Shell>, token: Option<String>) -> R<northem_licence::ProStatus> {
    match token {
        Some(t) => {
            // Refuse to store anything that does not verify, so a page cannot
            // plant junk that later reads as Pro.
            northem_licence::verify(&t, &northem_licence::trusted_keys(), now_s(), cfg!(feature = "sandbox")).map_err(err)?;
            shell.store.set(PRO_KEY, &t).map_err(err)?;
        }
        None => shell.store.remove(PRO_KEY).map_err(err)?,
    }
    Ok(pro_status(shell))
}

fn check_key(k: &str) -> R<()> {
    if k.is_empty() || k.len() > 200 || k.starts_with("pro.") || k.starts_with("window.") {
        return Err("key not allowed".into());
    }
    Ok(())
}

#[tauri::command]
pub fn store_get(shell: State<Shell>, key: String) -> R<Option<Value>> {
    check_key(&key)?;
    shell.store.get(&format!("page.{key}")).map_err(err)
}

#[tauri::command]
pub fn store_set(shell: State<Shell>, key: String, value: Value) -> R<()> {
    check_key(&key)?;
    shell.store.set(&format!("page.{key}"), &value).map_err(err)
}

fn check_doc(kind: &str, id: &str) -> R<()> {
    let ok = |s: &str| !s.is_empty() && s.len() <= 120 && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_:.".contains(&c));
    if ok(kind) && ok(id) { Ok(()) } else { Err("bad document key".into()) }
}

/// Offline copies of documents: script sync snapshots, boards, pages.
#[tauri::command]
pub fn doc_get(shell: State<Shell>, kind: String, id: String) -> R<Option<Value>> {
    check_doc(&kind, &id)?;
    shell.store.doc(&kind, &id).map_err(err)
}

#[tauri::command]
pub fn doc_put(shell: State<Shell>, kind: String, id: String, body: Value) -> R<()> {
    check_doc(&kind, &id)?;
    if kind == "script" {
        // Script snapshots must be well-formed, or a bad write could lose a queue.
        serde_json::from_value::<northem_sync::SyncSnapshot>(body.clone()).map_err(|e| format!("not a script snapshot: {e}"))?;
    }
    shell.store.put_doc(&kind, &id, &body).map_err(err)
}

#[tauri::command]
pub fn doc_list(shell: State<Shell>, kind: String) -> R<Vec<(String, i64)>> {
    check_doc(&kind, "x")?;
    shell.store.docs(&kind).map_err(err)
}

/// A native notification (Notification Centre, Action Centre, the desktop's
/// notification daemon). The web apps' own `new Notification()` calls arrive
/// here too, through the shim in bridge.js.
pub fn notify_native(handle: &AppHandle, title: &str, body: &str) -> R<()> {
    let clip = |s: &str, n: usize| s.chars().take(n).collect::<String>();
    handle.notification().builder().title(clip(title, 120)).body(clip(body, 400)).show().map_err(err)
}

#[tauri::command]
pub fn notify(handle: AppHandle, title: String, body: Option<String>) -> R<()> {
    notify_native(&handle, &title, body.as_deref().unwrap_or(""))
}

/// The count on the dock / taskbar icon (unread comments, waiting items). 0 clears it.
#[tauri::command]
pub fn badge(handle: AppHandle, count: u32) -> R<()> {
    let w = handle.get_webview_window("main").ok_or("no window")?;
    w.set_badge_count(if count == 0 { None } else { Some(count as i64) }).map_err(err)
}
