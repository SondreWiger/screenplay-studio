//! `northem://localhost/offline`: what the window shows when the app has no
//! bundled server and the network is down at launch. It lists the local copies
//! and the Flow shelf, and switches to the app by itself once the network is back.

use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager};

use crate::{apps, Shell};

pub fn serve(handle: &AppHandle, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let shell = handle.state::<Shell>();
    let spec = apps::spec(shell.app);
    if req.uri().path() != "/offline" {
        return Response::builder().status(404).body(b"Not found".to_vec()).unwrap();
    }
    let page = include_str!("offline.html")
        .replace("__NAME__", spec.app.label())
        .replace("__TARGET__", &format!("{}{}", spec.origin, spec.start_path));
    Response::builder()
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src https: ipc: http://ipc.localhost")
        .body(page.into_bytes())
        .unwrap()
}
