import Foundation

/// Connects the editor to the op log for scripts whose `sync_mode` is `dual`
/// or `log`. The editor keeps working with `ScriptElement` rows; this turns
/// its changes into element ops and the synced state back into rows. Scripts
/// in `legacy` mode never touch it. Mirrors `src/lib/sync/bridge.ts`.
@MainActor
final class ScriptOpLog {
    let scriptID: String
    let client: ScriptSyncClient
    /// The rows as the op log last saw them; the next diff starts here.
    private var synced: [ScriptElement] = []

    init(scriptID: String, transport: SyncTransport? = nil) {
        self.scriptID = scriptID
        client = ScriptSyncClient(clientID: Self.deviceID, transport: transport ?? HTTPSyncTransport(scriptID: scriptID))
        if let snap = Self.loadSnapshot(scriptID) { client.load(snap) }
        client.onChange = { [weak self] in self?.saveSnapshot() }
    }

    /// True once this device holds the script's log state, from a past sync
    /// or a stored snapshot. Until then the editor keeps saving rows directly,
    /// which the database logs too while the script is in `dual` mode.
    var isReady: Bool { client.head > 0 || client.hasUnsentChanges }

    /// Take over from row saving: catch up with the server (a full snapshot on
    /// first use) and return the rows the editor should show. Call with no
    /// unsent row edits, so nothing is recorded twice.
    func activate(current: [ScriptElement]) async throws -> [ScriptElement] {
        do { try await client.sync() } catch { if !isReady { throw error } }
        let next = rows(current: current)
        synced = next
        return next
    }

    /// Whether this script syncs through the op log. False when the column
    /// isn't there yet (migration not run) or the request fails.
    static func isEnabled(scriptID: String) async -> Bool {
        struct Row: Decodable { let sync_mode: String? }
        let query = PostgrestQuery("scripts").select("sync_mode").eq("id", scriptID).limit(1)
        guard let rows: [Row] = try? await Supabase.shared.execute(query), let mode = rows.first?.sync_mode else { return false }
        return mode == "dual" || mode == "log"
    }

    var unsentCount: Int { client.queue.count }

    // MARK: Rows <-> ops

    static func fields(of e: ScriptElement) -> SyncFields {
        var f = SyncFields(elementType: e.elementType.rawValue, content: e.content, sceneNumber: e.sceneNumber)
        f.isOmitted = e.isOmitted ?? false
        f.isRevised = e.isRevised ?? false
        f.revisionColor = (e.revisionColor ?? .white).rawValue
        return f
    }

    static func attrsChanged(_ a: ScriptElement, _ b: ScriptElement) -> SyncAttrs? {
        var out = SyncAttrs()
        var any = false
        if a.elementType != b.elementType { out.elementType = b.elementType.rawValue; any = true }
        if a.sceneNumber != b.sceneNumber { out.sceneNumber = b.sceneNumber ?? ""; any = true }
        if (a.isOmitted ?? false) != (b.isOmitted ?? false) { out.isOmitted = b.isOmitted ?? false; any = true }
        return any ? out : nil
    }

    /// Queue ops for whatever changed in the editor since the last call:
    /// deletes, inserts, edits, then moves for rows whose predecessor changed.
    func record(_ next: [ScriptElement]) {
        let before = Dictionary(synced.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
        let nextIDs = Set(next.map(\.id))
        for e in synced where !nextIDs.contains(e.id) { client.delete(e.id) }
        for (i, e) in next.enumerated() {
            let after = i > 0 ? next[i - 1].id : nil
            guard let old = before[e.id] else {
                _ = try? client.insert(after: after, Self.fields(of: e), id: e.id)
                continue
            }
            let content = old.content != e.content ? e.content : nil
            let attrs = Self.attrsChanged(old, e)
            if content != nil || attrs != nil { client.edit(e.id, content: content, attrs: attrs) }
        }
        for (i, e) in next.enumerated() where before[e.id] != nil {
            let view = client.elements()
            guard let at = view.firstIndex(where: { $0.id == e.id }) else { continue }
            let want = i > 0 ? next[i - 1].id : nil
            let have = at > 0 ? view[at - 1].id : nil
            if want != have { try? client.move(e.id, after: want) }
        }
        synced = next
    }

    /// Rows for the editor in script order, keeping each row's local-only
    /// fields (timestamps) when it already exists.
    func rows(current: [ScriptElement]) -> [ScriptElement] {
        let byID = Dictionary(current.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
        return client.elements().enumerated().map { i, s in
            var row = byID[s.id] ?? ScriptElement(id: s.id, scriptID: scriptID, elementType: .action, sortOrder: Double(i))
            row.elementType = ScriptElementType(rawValue: s.fields.elementType)
            row.content = s.fields.content
            row.sceneNumber = s.fields.sceneNumber
            row.isOmitted = s.fields.isOmitted
            row.isRevised = s.fields.isRevised
            row.revisionColor = s.fields.revisionColor.flatMap(RevisionColor.init(rawValue:))
            row.sortOrder = Double(i)
            return row
        }
    }

    /// Send what's queued and catch up. Returns the editor's new rows. Typing
    /// that happened while the request was out is recorded first, so the
    /// returned rows never drop it.
    func sync(current: () -> [ScriptElement]) async throws -> [ScriptElement] {
        record(current())
        try await client.sync()
        record(current())
        let next = rows(current: current())
        synced = next
        return next
    }

    // MARK: Storage

    /// One id per install, so the server can tell this device's ops apart.
    static var deviceID: String {
        let key = "ss.sync.device"
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = "ios-\(UUID().uuidString.lowercased())"
        UserDefaults.standard.set(id, forKey: key)
        return id
    }

    /// Application Support, not Caches: the queue holds unsent writing and the
    /// system may empty Caches whenever it likes.
    private static func snapshotURL(_ scriptID: String) -> URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("ScriptSync", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safe = scriptID.replacingOccurrences(of: "/", with: "_")
        return dir.appendingPathComponent("\(safe).json")
    }

    private static func loadSnapshot(_ scriptID: String) -> SyncSnapshot? {
        guard let data = try? Data(contentsOf: snapshotURL(scriptID)) else { return nil }
        return try? JSONDecoder().decode(SyncSnapshot.self, from: data)
    }

    private func saveSnapshot() {
        guard let data = try? JSONEncoder().encode(client.snapshot()) else { return }
        try? data.write(to: Self.snapshotURL(scriptID), options: .atomic)
    }
}

/// `/api/sync/scripts/:id` on the website, signed in with the Supabase token.
struct HTTPSyncTransport: SyncTransport {
    let scriptID: String
    var site: URL = AppLinks.website

    private var url: URL { site.appendingPathComponent("api/sync/scripts/\(scriptID)") }

    func push(_ body: SyncPushBody) async throws -> SyncPushResponse {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(body)
        return try await send(req)
    }

    func pull(since: Int) async throws -> SyncPullResponse {
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "since", value: String(since))]
        return try await send(URLRequest(url: parts.url!))
    }

    private func send<T: Decodable>(_ request: URLRequest) async throws -> T {
        var req = request
        req.timeoutInterval = 30
        req.setValue("Bearer \(try await Supabase.shared.validAccessToken())", forHTTPHeaderField: "Authorization")
        let data: Data, response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch let error as URLError where [.notConnectedToInternet, .dataNotAllowed, .networkConnectionLost, .timedOut].contains(error.code) {
            throw SupabaseError.offline
        } catch {
            throw SupabaseError.transport(error.localizedDescription)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(status) else {
            let message = (try? JSONDecoder().decode(SyncFailure.self, from: data))?.error ?? ""
            throw SupabaseError.http(status: status, message: message)
        }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw SupabaseError.decoding(error.localizedDescription) }
    }
}

/// The website's error body: { "error": "..." }.
private struct SyncFailure: Decodable { let error: String? }
