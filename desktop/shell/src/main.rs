//! Northem desktop shell: Screenplay Studio, Cinderra and Graphite on Windows,
//! macOS and Linux. One codebase, three builds (`tauri.<app>.conf.json`).
//!
//! The UI is each app's own web interface in the system webview (WebView2,
//! WKWebView, WebKitGTK): no bundled Chromium, so the download is a fraction of
//! Electron's and it starts in a blink. Everything below the UI is Rust: the
//! local store, the sync engine, Pro checks, and Flow between the apps.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod apps;
mod commands;
mod offline;
mod server;

use std::sync::Mutex;

use northem_flow::{App, Inbox};
use northem_store::Store;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;

pub struct Shell {
    pub app: App,
    pub store: Store,
    pub inbox: Mutex<Inbox>,
    pub server: Mutex<Option<server::LocalServer>>,
}

fn bridge_script(app: App) -> String {
    let origins: Vec<String> = apps::SPECS.iter().flat_map(|s| [s.origin.to_string(), s.origin.replace("https://", "https://www.")]).collect();
    include_str!("bridge.js")
        .replace("__TRUSTED_ORIGINS__", &serde_json::to_string(&origins).unwrap())
        .replace("__APP__", &serde_json::to_string(app.key()).unwrap())
}

/// Hands everything waiting in this app's inbox to the page.
pub fn deliver_inbox(handle: &AppHandle) {
    let shell = handle.state::<Shell>();
    let items = match shell.inbox.lock().unwrap_or_else(|e| e.into_inner()).take(shell.app) {
        Ok(items) if !items.is_empty() => items,
        _ => return,
    };
    let deliveries: Vec<serde_json::Value> = items.iter().map(|i| commands::delivery(shell.app, i)).collect();
    if let Some(w) = handle.get_webview_window("main") {
        // In the background: say so the way the OS does, so a scene sent from
        // Screenplay Studio is noticed in Cinderra without hunting for it.
        if !w.is_focused().unwrap_or(true) {
            let first = &items[0];
            let what = if first.title.is_empty() { first.text.chars().take(60).collect() } else { first.title.clone() };
            let title = if items.len() == 1 { format!("From {}", first.source.app.label()) } else { format!("{} items from {}", items.len(), first.source.app.label()) };
            let _ = commands::notify_native(handle, &title, &what);
        }
        let js = format!("window.__northemFlowArrived && window.__northemFlowArrived({})", serde_json::to_string(&deliveries).unwrap());
        let _ = w.eval(&js);
    }
}

fn focus_main(handle: &AppHandle) {
    if let Some(w) = handle.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn menu(handle: &AppHandle, me: App) -> tauri::Result<Menu<tauri::Wry>> {
    let m = Menu::default(handle)?;
    let items: Vec<MenuItem<tauri::Wry>> = App::ALL
        .iter()
        .enumerate()
        .filter(|(_, a)| **a != me)
        .map(|(i, a)| MenuItem::with_id(handle, format!("open:{}", a.key()), format!("Open {}", a.label()), true, Some(format!("CmdOrCtrl+Shift+{}", i + 1))))
        .collect::<Result<_, _>>()?;
    let sep = PredefinedMenuItem::separator(handle)?;
    let mut refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = items.iter().map(|i| i as _).collect();
    refs.push(&sep);
    let shelf = MenuItem::with_id(handle, "shelf", "Flow shelf", true, Some("CmdOrCtrl+Shift+F"))?;
    refs.push(&shelf);
    let northem = Submenu::with_items(handle, "Northem", true, &refs)?;
    m.append(&northem)?;
    Ok(m)
}

fn open_window(handle: &AppHandle, url: tauri::Url) -> tauri::Result<()> {
    let shell = handle.state::<Shell>();
    let spec = apps::spec(shell.app);
    let (w, h): (f64, f64) = shell.store.get("window.size").ok().flatten().unwrap_or((1360.0, 880.0));
    let opener = handle.clone();
    WebviewWindowBuilder::new(handle, "main", WebviewUrl::External(url))
        .title(spec.app.label())
        .inner_size(w, h)
        .min_inner_size(720.0, 480.0)
        .initialization_script(&bridge_script(spec.app))
        .on_navigation(move |u| {
            if apps::is_trusted(u) || apps::is_sign_in(u) || u.scheme() == "about" || u.scheme() == "data" || u.scheme() == "blob" {
                return true;
            }
            // Links out of the app open in the person's own browser.
            let _ = opener.opener().open_url(u.as_str(), None::<&str>);
            false
        })
        .build()?;
    Ok(())
}

fn main() {
    let ctx = tauri::generate_context!();
    let me = apps::from_identifier(&ctx.config().identifier);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|handle, _argv, _cwd| {
            focus_main(handle);
            deliver_inbox(handle);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::flow_send,
            commands::flow_put_shelf,
            commands::flow_shelf,
            commands::flow_take,
            commands::flow_get,
            commands::flow_convert,
            commands::open_app,
            commands::pro_status,
            commands::pro_set_token,
            commands::store_get,
            commands::store_set,
            commands::doc_get,
            commands::doc_put,
            commands::doc_list,
            commands::notify,
            commands::badge,
        ])
        .register_uri_scheme_protocol("northem", |ctx, req| offline::serve(ctx.app_handle(), req))
        .setup(move |app| {
            let handle = app.handle().clone();
            let data = app.path().app_data_dir()?;
            let store = Store::open(&data.join("store.db"))?;
            let inbox = Inbox::open_default()?;
            app.manage(Shell { app: me, store, inbox: Mutex::new(inbox), server: Mutex::new(None) });

            app.set_menu(menu(&handle, me)?)?;
            app.on_menu_event(|handle, ev| {
                let id = ev.id().as_ref();
                if let Some(key) = id.strip_prefix("open:") {
                    if let Some(a) = App::parse(key) {
                        let _ = commands::launch(handle, a);
                    }
                } else if id == "shelf" {
                    if let Some(w) = handle.get_webview_window("main") {
                        let _ = w.eval("window.dispatchEvent(new CustomEvent('northem:show-shelf'))");
                    }
                }
            });

            // Another app poked us: read the inbox now.
            let h = handle.clone();
            if let Err(e) = northem_flow::listen(me, move || {
                let h2 = h.clone();
                let _ = h.run_on_main_thread(move || deliver_inbox(&h2));
            }) {
                eprintln!("flow listener: {e}");
            }

            // `screenplaystudio://…`, `cinderra://…`, `graphite://…`
            let h = handle.clone();
            app.deep_link().on_open_url(move |_ev| {
                focus_main(&h);
                deliver_inbox(&h);
            });
            #[cfg(any(target_os = "linux", windows))]
            let _ = app.deep_link().register_all();

            let url = server::start_url(&handle)?;
            open_window(&handle, url)?;
            Ok(())
        })
        .build(ctx)
        .expect("Northem desktop failed to start")
        .run(|handle, event| match event {
            RunEvent::WindowEvent { label, event: tauri::WindowEvent::Resized(size), .. } if label == "main" => {
                if let Some(w) = handle.get_webview_window("main") {
                    let scale = w.scale_factor().unwrap_or(1.0);
                    let logical = size.to_logical::<f64>(scale);
                    if logical.width > 0.0 {
                        let _ = handle.state::<Shell>().store.set("window.size", &(logical.width, logical.height));
                    }
                }
            }
            RunEvent::Exit => {
                if let Some(s) = handle.state::<Shell>().server.lock().unwrap_or_else(|e| e.into_inner()).take() {
                    s.stop();
                }
            }
            _ => {}
        });
}
