//! Where the window's pages come from, in order of preference:
//!
//! 1. `NORTHEM_DEV_URL` (a `next dev` server while developing).
//! 2. The app's own server bundled in the install (`next-server/` resources plus
//!    a `node` sidecar), on a fixed local port. Works with no network at all:
//!    local projects, drafts and the editor open on a plane, exactly like the
//!    Electron build did.
//! 3. The live site, when the build carries no bundled server. If the network
//!    is down at launch the window opens the offline page (`offline.rs`)
//!    instead, which lists local copies and retries by itself.

use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, Url};

use crate::{apps, Shell};

pub struct LocalServer {
    child: Child,
}

impl LocalServer {
    pub fn stop(mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn node_binary() -> Option<PathBuf> {
    // Tauri puts sidecars (`bundle.externalBin`) next to the main executable.
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    let p = dir.join(name);
    p.exists().then_some(p)
}

fn port_open(port: u16) -> bool {
    TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(150)).is_ok()
}

/// Is the live site reachable? A TCP connect, so it costs one round trip.
pub fn online(origin: &str) -> bool {
    let host = origin.trim_start_matches("https://");
    let Ok(mut addrs) = (host, 443).to_socket_addrs() else { return false };
    addrs.next().is_some_and(|a| TcpStream::connect_timeout(&a, Duration::from_millis(1500)).is_ok())
}

fn start_bundled(handle: &AppHandle, port: u16) -> Option<LocalServer> {
    let dir = handle.path().resource_dir().ok()?.join("next-server");
    let script = dir.join("server.js");
    if !script.exists() {
        return None;
    }
    let node = node_binary()?;
    // Something else holds the port (or a server a crash left behind): use a
    // fixed spare, so storage still lands on a stable origin.
    let port = if port_open(port) { port + 100 } else { port };
    start_on(&node, &dir, &script, port)
}

fn start_on(node: &PathBuf, dir: &PathBuf, script: &PathBuf, port: u16) -> Option<LocalServer> {
    let child = Command::new(node)
        .arg(script)
        .current_dir(dir)
        .env("PORT", port.to_string())
        .env("HOSTNAME", "127.0.0.1")
        .env("NODE_ENV", "production")
        .env("NORTHEM_DESKTOP", "1")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(30) {
        if port_open(port) {
            PORT.set(port).ok();
            return Some(LocalServer { child });
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let mut child = child;
    let _ = child.kill();
    None
}

static PORT: std::sync::OnceLock<u16> = std::sync::OnceLock::new();

pub fn start_url(handle: &AppHandle) -> tauri::Result<Url> {
    let shell = handle.state::<Shell>();
    let spec = apps::spec(shell.app);
    let parse = |s: &str| Url::parse(s).map_err(|e| tauri::Error::Anyhow(e.into()));
    if let Ok(dev) = std::env::var("NORTHEM_DEV_URL") {
        return parse(&dev);
    }
    if let Some(server) = start_bundled(handle, spec.port) {
        *shell.server.lock().unwrap_or_else(|e| e.into_inner()) = Some(server);
        let port = PORT.get().copied().unwrap_or(spec.port);
        return parse(&format!("http://127.0.0.1:{port}{}", spec.start_path));
    }
    if online(spec.origin) {
        return parse(&format!("{}{}", spec.origin, spec.start_path));
    }
    parse("northem://localhost/offline")
}
