import Foundation

// The script operation log, as the iPad and iPhone speak it. Same JSON as
// `src/lib/sync/ops.ts`; the web route is /api/sync/scripts/:id. See docs/sync.md.

/// The fields of an element that sync. Everything else is server-owned.
/// `elementType` and `revisionColor` stay raw strings so a type added on the
/// web later survives a round trip through an older app.
struct SyncFields: Codable, Hashable {
    var elementType: String
    var content: String
    var sceneNumber: String?
    var isOmitted: Bool?
    var isRevised: Bool?
    var revisionColor: String?
    var metadata: [String: JSONValue]?

    enum CodingKeys: String, CodingKey {
        case content, metadata
        case elementType = "element_type"
        case sceneNumber = "scene_number"
        case isOmitted = "is_omitted"
        case isRevised = "is_revised"
        case revisionColor = "revision_color"
    }

    init(elementType: String, content: String, sceneNumber: String? = nil) {
        self.elementType = elementType
        self.content = content
        self.sceneNumber = sceneNumber
    }

    /// Attribute edits laid over these fields (the web's `{ ...fields, ...attrs }`).
    func with(_ a: SyncAttrs?) -> SyncFields {
        guard let a else { return self }
        var f = self
        if let v = a.elementType { f.elementType = v }
        if let v = a.sceneNumber { f.sceneNumber = v }
        if let v = a.isOmitted { f.isOmitted = v }
        if let v = a.isRevised { f.isRevised = v }
        if let v = a.revisionColor { f.revisionColor = v }
        if let v = a.metadata { f.metadata = v }
        return f
    }
}

/// Attribute changes in an edit. Nil means unchanged.
struct SyncAttrs: Codable, Hashable {
    var elementType: String?
    var sceneNumber: String?
    var isOmitted: Bool?
    var isRevised: Bool?
    var revisionColor: String?
    var metadata: [String: JSONValue]?

    enum CodingKeys: String, CodingKey {
        case metadata
        case elementType = "element_type"
        case sceneNumber = "scene_number"
        case isOmitted = "is_omitted"
        case isRevised = "is_revised"
        case revisionColor = "revision_color"
    }

    init(elementType: String? = nil, sceneNumber: String? = nil, isOmitted: Bool? = nil) {
        self.elementType = elementType
        self.sceneNumber = sceneNumber
        self.isOmitted = isOmitted
    }

    func merged(over old: SyncAttrs?) -> SyncAttrs {
        guard let old else { return self }
        var a = old
        if let v = elementType { a.elementType = v }
        if let v = sceneNumber { a.sceneNumber = v }
        if let v = isOmitted { a.isOmitted = v }
        if let v = isRevised { a.isRevised = v }
        if let v = revisionColor { a.revisionColor = v }
        if let v = metadata { a.metadata = v }
        return a
    }
}

/// One operation on one element. A flat struct rather than an enum with
/// payloads: it encodes to exactly the web's JSON (nil fields are left out)
/// and the queue can fold later keystrokes into it in place.
struct ScriptOp: Codable, Hashable {
    enum Kind: String, Codable { case insert, edit, move, delete }

    var kind: Kind
    /// Unique per operation, made by the device, so a retry is harmless.
    var opID: String
    var elementID: String
    var sortKey: String?
    var fields: SyncFields?
    /// The element revision this op is based on. -1 on a delete still waiting
    /// for the server to answer for the element (resolved before sending).
    var baseRev: Int?
    /// The text at `baseRev`, so the server can merge three ways.
    var baseContent: String?
    var content: String?
    var attrs: SyncAttrs?

    enum CodingKeys: String, CodingKey {
        case kind, fields, content, attrs
        case opID = "op_id"
        case elementID = "element_id"
        case sortKey = "sort_key"
        case baseRev = "base_rev"
        case baseContent = "base_content"
    }
}

/// The server's state of one element.
struct SyncElement: Codable, Hashable, Identifiable {
    var id: String
    var sortKey: String
    /// Sequence number of the last operation that changed this element.
    var rev: Int
    var fields: SyncFields

    private enum Keys: String, CodingKey { case id, rev; case sortKey = "sort_key" }

    init(id: String, sortKey: String, rev: Int, fields: SyncFields) {
        self.id = id; self.sortKey = sortKey; self.rev = rev; self.fields = fields
    }

    // The web sends the fields flat beside id/sort_key/rev.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        id = try c.decode(String.self, forKey: .id)
        sortKey = try c.decode(String.self, forKey: .sortKey)
        rev = try c.decode(Int.self, forKey: .rev)
        fields = try SyncFields(from: decoder)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(id, forKey: .id)
        try c.encode(sortKey, forKey: .sortKey)
        try c.encode(rev, forKey: .rev)
        try fields.encode(to: encoder)
    }

    /// Set by the server when sync kept two versions of a line.
    var conflictKind: String? {
        if case .object(let m)? = fields.metadata?["sync_conflict"], case .string(let k)? = m["kind"] { return k }
        return nil
    }
}

struct OpResult: Codable, Hashable {
    /// applied, merged, conflict, noop or rejected.
    var opID: String
    var status: String
    var seq: Int?
    var reason: String?
    var conflictElementID: String?

    enum CodingKeys: String, CodingKey {
        case status, seq, reason
        case opID = "op_id"
        case conflictElementID = "conflict_element_id"
    }
}

/// One row of the log. Devices apply `element` (the state after the op), not the raw op.
struct LoggedOp: Codable, Hashable {
    var seq: Int
    var opID: String
    var kind: String
    var elementID: String
    var status: String
    var element: SyncElement?

    enum CodingKeys: String, CodingKey {
        case seq, kind, status, element
        case opID = "op_id"
        case elementID = "element_id"
    }
}

struct SyncPushBody: Encodable {
    var clientID: String
    var ops: [ScriptOp]
    var since: Int
    enum CodingKeys: String, CodingKey { case ops, since; case clientID = "client_id" }
}

struct SyncPushResponse: Decodable {
    var head: Int
    var results: [OpResult]
    var ops: [LoggedOp]
    var more: Bool
}

struct SyncPullResponse: Decodable {
    var head: Int
    var ops: [LoggedOp]
    var snapshot: [SyncElement]?
    var more: Bool
}

/// What a device keeps between launches: confirmed state plus unsent ops.
struct SyncSnapshot: Codable {
    var head: Int
    var elements: [SyncElement]
    var queue: [ScriptOp]
}
