import Foundation

/// Fractional sort keys for script elements. Byte-for-byte the same algorithm
/// as `src/lib/sync/keys.ts` on the web; `docs/sync-vectors.json` pins it.
///
/// Order is plain byte order (Postgres `COLLATE "C"`), ties broken by element
/// id. Inserting between two lines makes a key between theirs, so two people
/// adding scenes never renumber each other's lines.
enum SortKeys {
    static let digits = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".utf8)
    static let base = 62

    struct OrderError: Error, CustomStringConvertible {
        let description: String
    }

    private static func digit(_ c: UInt8) -> Int? {
        switch c {
        case 48...57: return Int(c) - 48        // 0-9
        case 65...90: return Int(c) - 65 + 10   // A-Z
        case 97...122: return Int(c) - 97 + 36  // a-z
        default: return nil
        }
    }

    static func isValid(_ key: String) -> Bool {
        let b = Array(key.utf8)
        return !b.isEmpty && b.last != 48 && b.allSatisfy { digit($0) != nil }
    }

    /// Byte order, matching `COLLATE "C"`. Swift's `<` on String is Unicode
    /// order, which agrees for these ASCII digits, but say what we mean.
    static func less(_ a: String, _ b: String) -> Bool {
        Array(a.utf8).lexicographicallyPrecedes(Array(b.utf8))
    }

    private static func midpoint(_ a: ArraySlice<UInt8>, _ b: ArraySlice<UInt8>?) -> [UInt8] {
        let a = Array(a)
        if let b = b.map(Array.init) {
            var n = 0
            while n < b.count && (n < a.count ? a[n] : 48) == b[n] { n += 1 }
            if n > 0 { return Array(b[0..<n]) + midpoint(a.dropFirst(n), b.dropFirst(n)) }
        }
        let da = a.first.flatMap(digit) ?? 0
        let db = b.flatMap { $0.first }.flatMap(digit) ?? base
        if db - da > 1 { return [digits[(da + db + 1) / 2]] }   // JS Math.round of a half
        if let b, b.count > 1 { return [b[b.startIndex]] }
        return [digits[da]] + midpoint(a.dropFirst(), nil)
    }

    /// A key strictly between `a` and `b`; nil is the start or end of the script.
    static func between(_ a: String?, _ b: String?) throws -> String {
        if let a, !isValid(a) { throw OrderError(description: "Invalid sort key \"\(a)\"") }
        if let b, !isValid(b) { throw OrderError(description: "Invalid sort key \"\(b)\"") }
        if let a, let b, !less(a, b) { throw OrderError(description: "Sort keys out of order: \"\(a)\" >= \"\(b)\"") }
        let bytes = midpoint(ArraySlice(Array((a ?? "").utf8)), b.map { ArraySlice(Array($0.utf8)) })
        return String(decoding: bytes, as: UTF8.self)
    }

    /// `n` keys, in order, strictly between `a` and `b`.
    static func between(_ a: String?, _ b: String?, count n: Int) throws -> [String] {
        if n <= 0 { return [] }
        if n == 1 { return [try between(a, b)] }
        let mid = try between(a, b)
        let left = (n - 1) / 2
        return try between(a, mid, count: left) + [mid] + between(mid, b, count: n - 1 - left)
    }

    /// The key for a legacy `sort_order` (double precision). Same as the web's
    /// `legacySortKey` and the database's `sps_legacy_sort_key()`.
    static func legacy(_ sortOrder: Double) -> String {
        let x = sortOrder.isFinite ? sortOrder : 0
        var whole = x.rounded(.down) + pow(Double(base), 5)
        var frac = x - x.rounded(.down)
        if whole < 1 { whole = 1; frac = 0 }
        // Doubles throughout, like the JS original, so huge values agree too.
        var n = whole
        var out = [UInt8](repeating: 48, count: 6)
        for i in stride(from: 5, through: 0, by: -1) {
            out[i] = digits[Int(fmod(n, Double(base)))]
            n = (n / Double(base)).rounded(.down)
        }
        for _ in 0..<4 {
            frac *= Double(base)
            let d = frac.rounded(.down)
            out.append(digits[Int(d)])
            frac -= d
        }
        while out.last == 48 { out.removeLast() }
        return out.isEmpty ? "1" : String(decoding: out, as: UTF8.self)
    }
}
