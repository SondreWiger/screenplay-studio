# Script sync (4.0)

One sync engine for web, desktop, iOS and Android. Offline first. Rule 1 of 4.0: the script never loses a word.

## Model

- A script is a set of **elements** (one row in `script_elements` each). Order is the `sort_key` string (byte order, `COLLATE "C"`), ties broken by id. Keys are fractional (`src/lib/sync/keys.ts`): inserting between two lines makes a key between theirs, so nobody's lines get renumbered.
- Devices never send rows. They send **operations** on one element: `insert`, `edit`, `move`, `delete` (`src/lib/sync/ops.ts`). Each has a device-made `op_id`, so a retry is harmless.
- The server applies ops in order and appends them to **`script_ops`** with a per-script sequence number (`seq`). `scripts.op_head` is the latest. Every element carries `rev`: the `seq` of the last op that changed it.
- Devices catch up by reading the log from the last `seq` they have. Each log row carries the element's full state after the op, so a device just applies it (`replay()`).

## Merge rules (`src/lib/sync/engine.ts`)

| Op | Situation | Result |
|---|---|---|
| edit | element unchanged since the device's `base_rev` | applied |
| edit | changed on the server too | three-way word merge (`merge.ts`) using `base_content` |
| edit | can't merge (same words changed, two inserts at one spot) | server text stays; incoming text becomes a new element right after it; both carry `metadata.sync_conflict` |
| edit | element was deleted elsewhere | element comes back with the edit, flagged `deleted_elsewhere` |
| delete | element edited since `base_rev` | not deleted, flagged `edited_elsewhere` |
| move | any | last write wins |
| insert | id already exists | no-op (a retry) |

Attributes (type, scene number, flags) are last write wins. No CRDT: element ops plus a text merge cover real screenwriting conflicts, and the engine is pure TypeScript tested to exhaustion (`tests/sync/`, including a 300-seed two-device airplane-mode simulation).

## API

`GET /api/sync/scripts/:id?since=N` → `{ head, ops: LoggedOp[], more, snapshot? }`. `since=0` returns the whole script as `snapshot`.

`POST /api/sync/scripts/:id` with `{ client_id, ops: ScriptOp[], since }` → `{ head, results: OpResult[], ops: LoggedOp[], more }`. At most 500 ops per call. Signed in by cookie (web) or `Authorization: Bearer <supabase access token>` (apps). Viewers get 403.

The route reads state, runs the engine and calls `sync_commit_ops()`, which checks write access, locks the script row, refuses if `op_head` moved (`stale_head`, the route retries) and writes log, elements and tombstones in one transaction. It also keeps the integer `sort_order` in step for readers that still use it.

## Device client (`src/lib/sync/client.ts`)

1. Apply the change locally and queue the op. The queue keeps one edit per element and the text its first queued edit was based on.
2. `sync()`: push the queue with `since = head`; apply the returned log rows; drop ops the server answered. Offline or failed: the queue stays.
3. Persist `save()` (head, confirmed elements, queue) and `load()` it on start.
4. Never change an op that is on its way to the server. A change made while a push is out becomes a new op: an edit carries `base_content` = the text that was sent, so the server merges it cleanly; a delete is queued with `base_rev: -1` and gets the element's revision from the server's answer before it is sent.

Swift and Kotlin clients follow the same steps and the same key algorithm. `docs/sync-vectors.json` (written by `tests/sync/vectors.test.ts`) pins the sort keys and a sample server answer; each client's tests must reproduce it. Show `metadata.sync_conflict` elements with a marker the writer can resolve.

### iPhone and iPad (`mobile/ScreenplayStudio/Core/Sync/`)

- `SortKeys.swift`, `SyncOps.swift`, `ScriptSyncClient.swift`: the same client as the web's, in Swift.
- `ScriptOpLog.swift`: connects the editor (`EditorViewModel`) for scripts in `dual` or `log` mode. Rows are diffed into ops, the snapshot and queue live in Application Support (not Caches), and the transport calls `/api/sync/scripts/:id` on the website with the Supabase access token. Until the first successful sync the editor keeps saving rows, which the trigger logs.
- Realtime row events only trigger a pull in op-log mode; applying them as rows would look like local edits.
- Tests: `mobile/SyncTests/run.sh` on a Mac (no Xcode test target needed).

### Android (`android/app/src/main/java/no/northem/screenplaystudio/data/sync/`)

- `SortKeys.kt`, `SyncOps.kt`, `ScriptSyncClient.kt`: the same client again, in Kotlin (kotlinx.serialization, plain JVM).
- `ScriptOpLog.kt`: the editor bridge (`ui/editor/EditorViewModel.kt`), snapshot and queue in `filesDir/script-sync/`, transport through `Supabase.site()` to `/api/sync/scripts/:id`.
- Tests: `SyncClientTest` (`./gradlew :app:testDebugUnitTest --tests '*SyncClientTest'`), checked against the same vectors.

## Rollout

`scripts.sync_mode`: `legacy` → `dual` → `log`.

- The migration logs every row write from today's clients through a trigger (`legacy_upsert` / `legacy_delete`), so the log is complete from day one and old and new clients see each other's changes.
- A content edit from an old client keeps the element's position (old clients echo a stale `sort_order`); a write that only changes `sort_order` is a reorder.
- The web editor is wired (`src/lib/sync/bridge.ts`, hooks in `src/lib/stores.ts`): for a script in `dual` or `log` it sends element ops through the client instead of rows, keeps the device snapshot and queue in localStorage, and refreshes the editor from the synced state after each round trip. Turn it on for one script with `update scripts set sync_mode = 'dual' where id = '…';` (Erotomania first).
- January: more scripts on `dual`; nightly compare. Switch all scripts to `log` before launch; keep the row path for rollback through launch.

Known gap while old clients still write rows: an insert from an old client is placed by its integer `sort_order`, which can sit next to, not exactly between, lines inserted through the log. It goes away when every client is on the log.
