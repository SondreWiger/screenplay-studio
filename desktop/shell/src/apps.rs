//! Which app this build is, and where its pages come from.

use northem_flow::App;
use northem_licence::Product;

pub struct AppSpec {
    pub app: App,
    pub product: Product,
    pub origin: &'static str,
    pub start_path: &'static str,
    /// Stable local port for the bundled server, so browser storage (keyed by
    /// origin, port included) survives restarts. Same reasoning as the old
    /// Electron shell's 47820.
    pub port: u16,
}

pub const SPECS: [AppSpec; 3] = [
    AppSpec { app: App::Sps, product: Product::Sps, origin: "https://screenplaystudio.fun", start_path: "/dashboard", port: 47820 },
    AppSpec { app: App::Cinderra, product: Product::Cinderra, origin: "https://cinderra.fun", start_path: "/", port: 47821 },
    AppSpec { app: App::Graphite, product: Product::Graphite, origin: "https://graphite.cinderra.fun", start_path: "/", port: 47822 },
];

pub fn spec(app: App) -> &'static AppSpec {
    SPECS.iter().find(|s| s.app == app).expect("every app has a spec")
}

/// The build's identity comes from its bundle identifier (`tauri.<app>.conf.json`).
pub fn from_identifier(id: &str) -> App {
    if id.contains("graphite") {
        App::Graphite
    } else if id.contains("cinderra") {
        App::Cinderra
    } else {
        App::Sps
    }
}

/// Pages that get the desktop bridge and stay inside the app window.
pub fn is_trusted(url: &tauri::Url) -> bool {
    let host = url.host_str().unwrap_or("");
    match url.scheme() {
        "https" => SPECS.iter().any(|s| s.origin.trim_start_matches("https://") == host || format!("www.{}", s.origin.trim_start_matches("https://")) == host),
        "http" => host == "127.0.0.1" || host == "localhost",
        "northem" | "tauri" => true,
        _ => false,
    }
}

/// Sign-in pages may load in the window (they hand back to the app); they never
/// get the bridge. Everything else opens in the person's browser.
pub fn is_sign_in(url: &tauri::Url) -> bool {
    let host = url.host_str().unwrap_or("");
    host.ends_with(".supabase.co")
        || host == "accounts.google.com"
        || host == "appleid.apple.com"
        || host == "github.com"
        || host == "portal.northem.group"
        || host == "www.paypal.com"
}
