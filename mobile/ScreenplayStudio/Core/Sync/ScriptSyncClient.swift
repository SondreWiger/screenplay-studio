import Foundation

/// How the client reaches the server. `HTTPSyncTransport` in the app, a fake in tests.
protocol SyncTransport: Sendable {
    func push(_ body: SyncPushBody) async throws -> SyncPushResponse
    func pull(since: Int) async throws -> SyncPullResponse
}

/// Device side of the op log: the same steps as the web's `ScriptSyncClient`
/// (`src/lib/sync/client.ts`), so an iPad, a phone and a browser editing the
/// same script converge.
///
/// - Every local change is applied at once and queued as an op.
/// - The queue keeps one edit per element and remembers the text the first
///   queued edit was based on, so the server can merge three ways.
/// - `sync()` sends the queue and catches up from the log in one round trip.
///   Ops stay queued until the server has answered for them, so losing signal
///   mid-push loses nothing; the server ignores op_ids it has seen.
/// - An op on its way to the server is never changed. A change made meanwhile
///   becomes a new op: an edit is based on the text that was sent, and a delete
///   waits for the server's answer to learn the element's revision.
@MainActor
final class ScriptSyncClient {
    let clientID: String
    private let transport: SyncTransport
    private let newID: () -> String

    private(set) var head = 0
    /// Confirmed server state.
    private var base: [String: SyncElement] = [:]
    private(set) var queue: [ScriptOp] = []
    /// op_ids sent and not yet answered.
    private var inflight = Set<String>()
    private var counter = 0
    private var syncing = false
    /// Ops the server kept both versions of, or refused. The editor shows these.
    private(set) var conflicts: [OpResult] = []
    var onChange: (@MainActor () -> Void)?

    init(clientID: String, transport: SyncTransport, newID: @escaping () -> String = { UUID().uuidString.lowercased() }) {
        self.clientID = clientID
        self.transport = transport
        self.newID = newID
    }

    func load(_ s: SyncSnapshot) {
        head = s.head
        base = Dictionary(s.elements.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
        queue = s.queue
    }

    func snapshot() -> SyncSnapshot {
        SyncSnapshot(head: head, elements: Array(base.values), queue: queue)
    }

    var hasUnsentChanges: Bool { !queue.isEmpty }

    /// Server state with the local queue on top: what the editor shows, in script order.
    func elements() -> [SyncElement] {
        var view = base
        for op in queue {
            switch op.kind {
            case .insert:
                if let key = op.sortKey, let f = op.fields { view[op.elementID] = SyncElement(id: op.elementID, sortKey: key, rev: 0, fields: f) }
            case .delete:
                view[op.elementID] = nil
            case .move:
                if var e = view[op.elementID], let key = op.sortKey { e.sortKey = key; view[e.id] = e }
            case .edit:
                if var e = view[op.elementID] {
                    e.fields = e.fields.with(op.attrs)
                    if let c = op.content { e.fields.content = c }
                    view[e.id] = e
                }
            }
        }
        return Self.ordered(view.values)
    }

    static func ordered<S: Sequence>(_ els: S) -> [SyncElement] where S.Element == SyncElement {
        els.sorted { a, b in
            if a.sortKey != b.sortKey { return SortKeys.less(a.sortKey, b.sortKey) }
            return SortKeys.less(a.id, b.id)
        }
    }

    private func nextOpID() -> String {
        counter += 1
        let ms = String(Int(Date().timeIntervalSince1970 * 1000), radix: 36)
        return "\(clientID):\(ms):\(String(counter, radix: 36)):\(newID().prefix(8))"
    }

    private func isInflight(_ op: ScriptOp) -> Bool { inflight.contains(op.opID) }

    /// Index of the queued, not yet sent op of this kind for this element.
    private func openOp(_ kind: ScriptOp.Kind, _ id: String) -> Int? {
        queue.firstIndex { $0.kind == kind && $0.elementID == id && !isInflight($0) }
    }

    private func keyAfter(_ afterID: String?, in els: [SyncElement]) throws -> String {
        let i = afterID.flatMap { id in els.firstIndex { $0.id == id } } ?? -1
        let a = i >= 0 ? els[i].sortKey : nil
        let b = i + 1 < els.count ? els[i + 1].sortKey : nil
        return try SortKeys.between(a, b)
    }

    // MARK: Local changes

    /// Insert after `afterID` (nil = at the start). Returns the new element id.
    @discardableResult
    func insert(after afterID: String?, _ fields: SyncFields, id: String? = nil) throws -> String {
        let id = id ?? newID()
        let key = try keyAfter(afterID, in: elements())
        queue.append(ScriptOp(kind: .insert, opID: nextOpID(), elementID: id, sortKey: key, fields: fields))
        onChange?()
        return id
    }

    /// The text of the latest queued op for this element, if any carries one.
    private func queuedText(_ id: String) -> String? {
        for op in queue.reversed() where op.elementID == id {
            if op.kind == .insert { return op.fields?.content }
            if op.kind == .edit, let c = op.content { return c }
        }
        return nil
    }

    func edit(_ id: String, content: String? = nil, attrs: SyncAttrs? = nil) {
        if let i = openOp(.insert, id) {
            // Not on the server yet: fold the edit into the insert.
            var f = queue[i].fields!.with(attrs)
            if let content { f.content = content }
            queue[i].fields = f
        } else if let i = openOp(.edit, id) {
            if let content { queue[i].content = content }
            if let attrs { queue[i].attrs = attrs.merged(over: queue[i].attrs) }
        } else {
            let b = base[id]
            let sent = queue.contains { $0.elementID == id && isInflight($0) }
            guard b != nil || sent else { return }
            // Based on what this device last sent, so the server's three-way
            // merge sees our own earlier text as the common ancestor.
            queue.append(ScriptOp(kind: .edit, opID: nextOpID(), elementID: id, baseRev: b?.rev ?? 0,
                                  baseContent: queuedText(id) ?? b?.fields.content, content: content, attrs: attrs))
        }
        onChange?()
    }

    /// Move `id` to just after `afterID` (nil = to the start).
    func move(_ id: String, after afterID: String?) throws {
        let key = try keyAfter(afterID, in: elements().filter { $0.id != id })
        if let i = openOp(.insert, id) {
            queue[i].sortKey = key
        } else {
            queue.removeAll { $0.kind == .move && $0.elementID == id && !isInflight($0) }
            queue.append(ScriptOp(kind: .move, opID: nextOpID(), elementID: id, sortKey: key))
        }
        onChange?()
    }

    func delete(_ id: String) {
        let b = base[id]
        let sent = queue.contains { $0.elementID == id && isInflight($0) }
        let localOnly = openOp(.insert, id) != nil
        guard localOnly || b != nil || sent else { return }
        queue.removeAll { $0.elementID == id && !isInflight($0) }
        // An element the server is still creating gets its revision once it answers.
        if !localOnly { queue.append(ScriptOp(kind: .delete, opID: nextOpID(), elementID: id, baseRev: sent ? -1 : b!.rev)) }
        onChange?()
    }

    // MARK: Sync

    /// The ops to send now. A delete still waiting for a revision goes once
    /// nothing earlier for its element is in the same batch.
    private func outgoing() -> [ScriptOp] {
        var out: [ScriptOp] = []
        var touched = Set<String>()
        for i in queue.indices {
            if queue[i].kind == .delete, (queue[i].baseRev ?? 0) < 0 {
                if touched.contains(queue[i].elementID) { break }
                queue[i].baseRev = base[queue[i].elementID]?.rev ?? 0
            }
            touched.insert(queue[i].elementID)
            out.append(queue[i])
        }
        return out
    }

    private func apply(_ rows: [LoggedOp]) {
        let fresh = rows.filter { $0.seq > head }.sorted { $0.seq < $1.seq }
        guard !fresh.isEmpty else { return }
        for r in fresh { base[r.elementID] = r.element }
        head = max(head, fresh.last!.seq)
    }

    /// Send the queue and catch up. Safe to call any time; throws when offline.
    /// A call while another is running returns at once (the running one, or the
    /// next scheduled one, picks the changes up).
    func sync() async throws {
        guard !syncing else { return }
        syncing = true
        defer { syncing = false }
        if head == 0 && base.isEmpty {
            let first = try await transport.pull(since: 0)
            if let snap = first.snapshot { base = Dictionary(snap.map { ($0.id, $0) }, uniquingKeysWith: { $1 }) }
            head = first.head
        }
        if !queue.isEmpty {
            let sent = outgoing()
            sent.forEach { inflight.insert($0.opID) }
            let res: SyncPushResponse
            do {
                res = try await transport.push(SyncPushBody(clientID: clientID, ops: sent, since: head))
            } catch {
                sent.forEach { inflight.remove($0.opID) }
                throw error
            }
            sent.forEach { inflight.remove($0.opID) }
            apply(res.ops)
            let answered = Set(res.results.map(\.opID))
            queue.removeAll { answered.contains($0.opID) }
            conflicts += res.results.filter { $0.status == "conflict" || $0.status == "rejected" }
            if res.more { try await catchUp() }
        } else {
            try await catchUp()
        }
        onChange?()
    }

    private func catchUp() async throws {
        while true {
            let res = try await transport.pull(since: head)
            apply(res.ops)
            if !res.more { head = max(head, res.head); break }
        }
    }

    func clearConflicts() { conflicts = [] }
}
