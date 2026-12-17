# Northem Desktop

Screenplay Studio, Cinderra and Graphite as desktop apps for **Windows, macOS and Linux**, built in Rust on [Tauri 2](https://tauri.app).

- **Small and fast.** The apps use the system webview (WebView2, WKWebView, WebKitGTK) instead of shipping Chromium, so a download is a fraction of the Electron build's and windows open in a blink.
- **Offline first.** Scripts sync through the same op log as the web, iPhone and Android apps (`docs/sync.md`), checked against the same fixture. Work done offline is kept on disk and syncs by itself.
- **Flow between apps.** Drag a scene from Screenplay Studio onto a Cinderra board and it lands as a card; drop a Cinderra note into a script and it becomes scene heading, action and dialogue; send a character to Graphite and it arrives as a page. Items travel through a shared local inbox and a sub-millisecond poke, so nothing waits and nothing is lost.
- **Open core.** The core is AGPL-3.0. Pro tools stay closed and ship only in official builds. See [OPEN-CORE.md](OPEN-CORE.md).

## Layout

| Path | What |
|---|---|
| `crates/sync` | The script op log in Rust: sort keys, three-way merge, server rules, device client. Tests: `docs/sync-vectors.json` parity and a 300-seed two-device airplane-mode simulation. |
| `crates/flow` | Flow items, conversion into each app's native shape, the shared inbox and poke socket. |
| `crates/licence` | Pro entitlements: Ed25519 tokens the server signs and the app checks offline. Tests: `docs/entitlement-vectors.json` parity with the website's signer. |
| `crates/store` | Local SQLite store: offline document copies, page cache, settings. |
| `crates/addons` | Add-on manifests and the permission check every add-on call goes through. |
| `shell` | The Tauri app. One codebase, three builds (`tauri.conf.json` is Screenplay Studio, `tauri.cinderra.conf.json`, `tauri.graphite.conf.json`). |

How it fits together: [ARCHITECTURE.md](ARCHITECTURE.md). Building add-ons: [ADDONS.md](ADDONS.md). Contributing (and earning lifetime Pro): [CONTRIBUTING.md](CONTRIBUTING.md).

## Build

Needs Rust 1.80+ and, on Linux, `libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev`.

```bash
cd desktop
cargo test --workspace                       # every crate, including the parity fixtures
cargo run -p northem-desktop                 # Screenplay Studio against the live site
NORTHEM_DEV_URL=http://localhost:3000/dashboard cargo run -p northem-desktop   # against `npm run dev`
cargo run -p northem-desktop --features sandbox                                # contributor build (sandbox Pro)

cargo install tauri-cli --version "^2"
cargo tauri build                                      # Screenplay Studio installer
cargo tauri build --config tauri.cinderra.conf.json    # Cinderra
cargo tauri build --config tauri.graphite.conf.json    # Graphite
```

### Fully offline Screenplay Studio

To ship the app's own server inside the install (no network needed to open it, like the Electron build):

```bash
npm run electron:build:next          # repo root: builds .next/standalone with public/ and static/
node desktop/scripts/fetch-node.mjs  # downloads the Node runtime for this platform into shell/binaries/
cd desktop && cargo tauri build --config tauri.bundled.conf.json
```

Without the bundled server the app loads the live site and shows the offline page when the network is down at launch.

## For the web apps

Every page of the three apps gets `window.northemDesktop` when it runs in the desktop app. Feature-detect it; without it everything works as before.

```js
if (window.northemDesktop) {
  // Receive items other apps send here (already converted for this app).
  northemDesktop.flow.onReceive(({ item, native }) => { /* native.sps | native.cinderra | native.graphite */ });
  // Make something draggable into the other apps.
  el.addEventListener('dragstart', (e) => northemDesktop.flow.drag(e, flowItem));
  // Claim drops from other apps on an element.
  el.addEventListener('northem:flow-drop', (e) => e.preventDefault());
  el.addEventListener('northem:flow-item', (e) => insert(e.detail.native, e.detail.x, e.detail.y));
  // Pro
  const { pro } = await northemDesktop.pro.status();
}
```

## Production Pro key

```bash
cargo run -p northem-licence --example keygen
```

Put `NORTHEM_ENTITLEMENT_KEY` in the Screenplay Studio website's environment (never in git) and build release apps with `NORTHEM_ENTITLEMENT_PUBLIC_KEY=<hex> cargo tauri build`. Until then, release builds trust no Pro tokens (Pro tools stay locked) and only contributor builds accept the sandbox key.
