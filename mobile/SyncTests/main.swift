import Foundation

// MARK: tiny harness

var failures = 0
var checks = 0
func check(_ ok: Bool, _ what: @autoclosure () -> String, line: Int = #line) {
    checks += 1
    if !ok { failures += 1; print("FAIL line \(line): \(what())") }
}

// MARK: vectors from the web

/// Just enough JSON for the vector file (numbers stay numbers).
enum V: Decodable {
    case s(String), n(Double), a([V]), null
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let x = try? c.decode(String.self) { self = .s(x) }
        else if let x = try? c.decode(Double.self) { self = .n(x) }
        else { self = .a(try c.decode([V].self)) }
    }
    var str: String? { if case .s(let x) = self { return x }; return nil }
}

struct Vectors: Decodable {
    let between: [[String?]]
    let legacy: [[V]]
    let many: [[V]]
}

let path = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "../../docs/sync-vectors.json"
let raw = try Data(contentsOf: URL(fileURLWithPath: path))
let vectors = try JSONDecoder().decode(Vectors.self, from: raw)

for v in vectors.between {
    let got = try SortKeys.between(v[0], v[1])
    check(got == v[2], "between(\(v[0] ?? "nil"), \(v[1] ?? "nil")) = \(got), web says \(v[2] ?? "")")
}
for v in vectors.legacy {
    guard case .n(let n) = v[0], case .s(let want) = v[1] else { check(false, "bad legacy vector"); continue }
    check(SortKeys.legacy(n) == want, "legacy(\(n)) = \(SortKeys.legacy(n)), web says \(want)")
}
for v in vectors.many {
    guard case .n(let n) = v[2], case .a(let want) = v[3] else { check(false, "bad many vector"); continue }
    let got = try SortKeys.between(v[0].str, v[1].str, count: Int(n))
    check(got == want.compactMap(\.str), "between(count: \(Int(n))) differs from the web")
}
check(SortKeys.isValid("1V") && !SortKeys.isValid("10") && !SortKeys.isValid("") && !SortKeys.isValid("a-b"), "isValid")
check((try? SortKeys.between("2", "1")) == nil, "out of order throws")

// MARK: the server's JSON

struct PushFixture: Decodable { let push: SyncPushResponse }
let push = try JSONDecoder().decode(PushFixture.self, from: raw).push
check(push.head == 7, "push head")
check(push.results.map(\.status) == ["conflict", "applied", "conflict", "noop", "rejected"], "push statuses \(push.results.map(\.status))")
check(push.results[0].conflictElementID == "00000000-0000-4000-8000-000000000001", "conflict copy id")
check(push.ops.first?.element?.conflictKind == "text", "conflict mark on element")
check(push.ops.first?.element?.fields.elementType == "dialogue", "flat fields decode")

// Ops encode with the web's keys and leave out what's unset.
let op = ScriptOp(kind: .edit, opID: "x", elementID: "e", baseRev: 3, baseContent: "a", content: "b", attrs: SyncAttrs(sceneNumber: "12A"))
let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(op)) as! [String: Any]
check(Set(json.keys) == ["kind", "op_id", "element_id", "base_rev", "base_content", "content", "attrs"], "op keys \(json.keys.sorted())")
check((json["attrs"] as? [String: Any])?.keys.sorted() == ["scene_number"], "attrs keys")

// MARK: client rules, against a naive in-memory server

@MainActor final class FakeServer {
    var head = 0
    var elements: [String: SyncElement] = [:]
    var log: [LoggedOp] = []
    var seen = Set<String>()
    var online = true
    /// Runs while a push is "on the wire", after the server applied it.
    var during: (@MainActor () -> Void)?

    func push(_ body: SyncPushBody) throws -> SyncPushResponse {
        guard online else { throw URLError(.notConnectedToInternet) }
        // Round-trip through JSON, like the real thing.
        let ops = try JSONDecoder().decode([ScriptOp].self, from: JSONEncoder().encode(body.ops))
        var results: [OpResult] = []
        for op in ops {
            if seen.contains(op.opID) { results.append(OpResult(opID: op.opID, status: "noop")); continue }
            if op.kind == .delete, (op.baseRev ?? -1) < 0 { results.append(OpResult(opID: op.opID, status: "rejected", reason: "bad base_rev")); continue }
            seen.insert(op.opID)
            head += 1
            var status = "applied"
            var el: SyncElement?
            switch op.kind {
            case .insert: el = SyncElement(id: op.elementID, sortKey: op.sortKey!, rev: head, fields: op.fields!)
            case .move: el = elements[op.elementID]; el?.sortKey = op.sortKey!; el?.rev = head
            case .edit:
                if var cur = elements[op.elementID] {
                    if cur.rev > op.baseRev!, op.baseContent != cur.fields.content { status = "conflict" }
                    cur.fields = cur.fields.with(op.attrs)
                    if let c = op.content, status == "applied" { cur.fields.content = c }
                    cur.rev = head
                    el = cur
                }
            case .delete:
                if let cur = elements[op.elementID], cur.rev > op.baseRev! { status = "conflict"; el = cur; el?.rev = head }
            }
            elements[op.elementID] = el
            log.append(LoggedOp(seq: head, opID: op.opID, kind: op.kind.rawValue, elementID: op.elementID, status: status, element: el))
            results.append(OpResult(opID: op.opID, status: status, seq: head))
        }
        let answer = SyncPushResponse(head: head, results: results, ops: log.filter { $0.seq > body.since }, more: false)
        during?(); during = nil
        return answer
    }

    func pull(_ since: Int) throws -> SyncPullResponse {
        guard online else { throw URLError(.notConnectedToInternet) }
        if since == 0 { return SyncPullResponse(head: head, ops: [], snapshot: Array(elements.values), more: false) }
        return SyncPullResponse(head: head, ops: log.filter { $0.seq > since }, snapshot: nil, more: false)
    }
}

struct FakeTransport: SyncTransport {
    let server: FakeServer
    func push(_ body: SyncPushBody) async throws -> SyncPushResponse { try await server.push(body) }
    func pull(since: Int) async throws -> SyncPullResponse { try await server.pull(since) }
}

@MainActor func contents(_ c: ScriptSyncClient) -> [String] { c.elements().map(\.fields.content) }
@MainActor func serverContents(_ s: FakeServer) -> [String] { ScriptSyncClient.ordered(s.elements.values).map(\.fields.content) }

@MainActor func clientTests() async throws {
    var n = 0
    let ids = { () -> String in n += 1; return "id-\(n)" }

    // Two devices, one offline, converge.
    do {
        let srv = FakeServer()
        let a = ScriptSyncClient(clientID: "ipad", transport: FakeTransport(server: srv), newID: ids)
        let b = ScriptSyncClient(clientID: "iphone", transport: FakeTransport(server: srv), newID: ids)
        let h = try a.insert(after: nil, SyncFields(elementType: "scene_heading", content: "INT. CAFE - DAY"))
        let x = try a.insert(after: h, SyncFields(elementType: "action", content: "Mai walks in."))
        a.edit(x, content: "Mai storms in.") // folds into the queued insert
        check(a.queue.count == 2, "edit folds into insert")
        try await a.sync()
        try await b.sync()
        check(contents(b) == ["INT. CAFE - DAY", "Mai storms in."], "b catches up \(contents(b))")
        srv.online = false
        _ = try b.insert(after: h, SyncFields(elementType: "action", content: "Rain."))
        do { try await b.sync(); check(false, "offline sync should throw") } catch {}
        check(b.queue.count == 1, "queue kept offline")
        // Snapshot survives a relaunch.
        let saved = try JSONDecoder().decode(SyncSnapshot.self, from: JSONEncoder().encode(b.snapshot()))
        let b2 = ScriptSyncClient(clientID: "iphone", transport: FakeTransport(server: srv), newID: ids)
        b2.load(saved)
        check(contents(b2) == ["INT. CAFE - DAY", "Rain.", "Mai storms in."], "relaunch keeps the offline line")
        srv.online = true
        try await b2.sync()
        try await a.sync()
        check(contents(a) == contents(b2) && contents(a) == serverContents(srv), "converged \(contents(a)) / \(serverContents(srv))")
        try b2.move(x, after: nil)
        try await b2.sync(); try await a.sync()
        check(contents(a).first == "Mai storms in.", "move syncs")
    }

    // An edit made while a push is out is sent next time, not dropped.
    do {
        let srv = FakeServer()
        let a = ScriptSyncClient(clientID: "a", transport: FakeTransport(server: srv), newID: ids)
        let x = try a.insert(after: nil, SyncFields(elementType: "action", content: "Mai"))
        srv.during = { a.edit(x, content: "Mai runs") }
        try await a.sync()
        check(a.queue.count == 1 && a.queue[0].baseContent == "Mai", "mid-push edit queued on the sent text")
        try await a.sync()
        check(a.queue.isEmpty && serverContents(srv) == ["Mai runs"], "mid-push edit lands \(serverContents(srv))")
    }

    // A delete made while the insert is out waits for its revision.
    do {
        let srv = FakeServer()
        let a = ScriptSyncClient(clientID: "a", transport: FakeTransport(server: srv), newID: ids)
        let x = try a.insert(after: nil, SyncFields(elementType: "action", content: "Gone soon."))
        srv.during = { a.delete(x) }
        try await a.sync()
        check(a.queue.first?.baseRev == -1, "delete waits")
        try await a.sync()
        check(a.queue.isEmpty && srv.elements.isEmpty && a.elements().isEmpty, "delete lands")
        check(a.conflicts.isEmpty, "no conflicts \(a.conflicts)")
    }

    // A local-only line deleted before sending never reaches the server.
    do {
        let srv = FakeServer()
        let a = ScriptSyncClient(clientID: "a", transport: FakeTransport(server: srv), newID: ids)
        let x = try a.insert(after: nil, SyncFields(elementType: "action", content: "Typo"))
        a.delete(x)
        check(a.queue.isEmpty, "local insert+delete cancel")
    }
}

do { try await clientTests() } catch { failures += 1; print("FAIL: threw \(error)") }
print(failures == 0 ? "OK: \(checks) checks passed" : "\(failures) of \(checks) checks failed")
exit(failures == 0 ? 0 : 1)
