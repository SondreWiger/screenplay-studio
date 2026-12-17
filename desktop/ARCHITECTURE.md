# Architecture

## Why Tauri, not a pure Rust UI

The three apps are large, mature web interfaces (Screenplay Studio alone has 40+ tools). A native Rust UI (egui, Iced, Slint, GPUI) would mean rewriting all of them and keeping two copies of every feature in step with the web and mobile apps for years. That is the slow road, and a competitor with one editor would overtake us while we rebuilt.

Tauri 2 gives the parts that matter on the desktop without that cost:

| | Electron (old SPS desktop) | Tauri 2 (this) |
|---|---|---|
| Engine | Bundled Chromium + Node | The OS webview + Rust |
| App code below the UI | JavaScript | Rust |
| Download | ~150 MB | ~5–10 MB (remote), ~45 MB with the bundled server |
| Memory at idle | Chromium + Node processes | One webview process |
| Platforms | Windows, macOS, Linux | Windows, macOS, Linux (and later iOS/Android) |

So the UI is each app's existing web interface, and **everything below it is Rust**: the local store, the sync engine, Pro checks, add-on permissions and Flow between the apps. A screen can move to native Rust later without changing anything else, because the bridge (`window.northemDesktop`) is the only contract.

## The pieces

```
 ┌──────────── Screenplay Studio ─┐  ┌──────── Cinderra ─┐  ┌──────── Graphite ─┐
 │ web UI (system webview)        │  │ web UI            │  │ web UI            │
 │   window.northemDesktop        │  │                   │  │                   │
 ├────────────────────────────────┤  ├───────────────────┤  ├───────────────────┤
 │ shell (Tauri): commands, menu, │  │ same shell,       │  │ same shell,       │
 │ notifications, deep links      │  │ other config      │  │ other config      │
 │ store · sync · licence · addons│  │                   │  │                   │
 └───────────────┬────────────────┘  └─────────┬─────────┘  └─────────┬─────────┘
                 │        poke (local socket / named pipe, <1 ms)     │
                 └──────────────┬──────────────┴───────────────────────┘
                     shared inbox + shelf: <data dir>/Northem/flow.db (SQLite, WAL)
```

### Offline and online

- **Scripts** use the op log (`crates/sync`, the same rules as `src/lib/sync`). The Rust client keeps the queue and the confirmed state; `docs.put('script', id, snapshot)` stores them on every change. Pushing and catching up is one round trip; going offline mid-push loses nothing because the server ignores op ids it has seen.
- **Where pages come from** (`shell/src/server.rs`): a dev server, else the app's own server bundled in the install (fully offline, like the Electron build), else the live site, else the offline page that lists local copies and switches back by itself.
- **Equal sort keys.** Two devices that insert at the same spot offline can get the same key. The clients used to throw when inserting next to such a pair; the TypeScript and Rust clients now place after the whole tie (`keyAfter`). The Swift and Kotlin clients need the same three-line change.

### Flow

A Flow item (`crates/flow/src/item.rs`) carries plain text, optional HTML, script lines for scenes, a URL for images and links, extra props, a reference to its source, and the source app's untouched JSON. `convert.rs` makes each app's native shape: a scene becomes a Cinderra note card or Graphite heading + quotes; a Cinderra note becomes scene heading, action, character and dialogue; a character becomes a Graphite page with its traits as a list.

Sending writes the item into the shared inbox first, then pokes the target's socket. If the target is running it reads its inbox at once (and shows a native notification when it is in the background); if not, the sender opens it with its URL scheme and it drains the inbox on start. Drags carry the Flow MIME type plus plain text and HTML; because custom types do not survive every cross-process drag, the item also goes on the shelf and its id rides in the HTML.

### Pro

See [OPEN-CORE.md](OPEN-CORE.md). In short: the server signs an Ed25519 entitlement (`/api/desktop/entitlement`), the app checks it offline with the public key (`crates/licence`), Pro code lives outside the public repo, and the production layer is enforced by the database too.

### Notifications

`northemDesktop.notify()` and the web apps' existing `new Notification()` calls become native notifications (Notification Centre, Action Centre, libnotify). `northemDesktop.badge(n)` sets the dock / taskbar count.

## Next steps

1. Wire the web apps to the bridge: draggable scenes, elements and characters in SPS; drop targets and `onReceive` in Cinderra boards and Graphite pages; badges from unread comments.
2. Native sync loop in Rust so scripts keep syncing with the window closed (the client is ready; it needs the HTTPS transport and a Supabase token handoff).
3. Signed and notarised macOS and Windows builds (needs the Apple Developer and code-signing certificates), and the Tauri updater with a signed feed.
4. Add-on runtime: a sandboxed webview per add-on, every call through `northem_addons::authorize`.
