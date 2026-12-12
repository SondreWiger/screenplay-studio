package no.northem.screenplaystudio.data.sync

import kotlin.math.floor
import kotlin.math.pow

/**
 * Fractional sort keys for script elements. Byte-for-byte the same algorithm
 * as src/lib/sync/keys.ts on the web and SortKeys.swift on iOS;
 * docs/sync-vectors.json pins it.
 *
 * Order is plain byte order (Postgres `COLLATE "C"`), ties broken by element
 * id. Inserting between two lines makes a key between theirs, so two people
 * adding scenes never renumber each other's lines.
 */
object SortKeys {
    const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    private const val BASE = 62

    private fun digit(c: Char): Int = DIGITS.indexOf(c).also { require(it >= 0) { "Invalid sort key digit \"$c\"" } }

    fun isValid(key: String): Boolean = key.isNotEmpty() && !key.endsWith('0') && key.all { DIGITS.indexOf(it) >= 0 }

    /** Byte order; the digits are ASCII, so String.compareTo agrees. */
    fun compare(a: String, b: String): Int = a.compareTo(b)

    private fun midpoint(a: String, b: String?): String {
        if (b != null) {
            var n = 0
            while (n < b.length && (a.getOrNull(n) ?: '0') == b[n]) n++
            if (n > 0) return b.substring(0, n) + midpoint(a.drop(n), b.substring(n))
        }
        val da = if (a.isNotEmpty()) digit(a[0]) else 0
        val db = if (b != null) digit(b[0]) else BASE
        if (db - da > 1) return DIGITS[(da + db + 1) / 2].toString() // JS Math.round of a half
        if (b != null && b.length > 1) return b.substring(0, 1)
        return DIGITS[da] + midpoint(a.drop(1), null)
    }

    /** A key strictly between [a] and [b]; null is the start or end of the script. */
    fun between(a: String?, b: String?): String {
        require(a == null || isValid(a)) { "Invalid sort key \"$a\"" }
        require(b == null || isValid(b)) { "Invalid sort key \"$b\"" }
        require(a == null || b == null || a < b) { "Sort keys out of order: \"$a\" >= \"$b\"" }
        return midpoint(a ?: "", b)
    }

    /** [n] keys, in order, strictly between [a] and [b]. */
    fun between(a: String?, b: String?, n: Int): List<String> {
        if (n <= 0) return emptyList()
        if (n == 1) return listOf(between(a, b))
        val mid = between(a, b)
        val left = (n - 1) / 2
        return between(a, mid, left) + mid + between(mid, b, n - 1 - left)
    }

    /**
     * The key for a legacy `sort_order` (double precision). Same as the web's
     * legacySortKey and the database's sps_legacy_sort_key(). Doubles
     * throughout, like the JS original, so huge values agree too.
     */
    fun legacy(sortOrder: Double): String {
        val x = if (sortOrder.isFinite()) sortOrder else 0.0
        var n = floor(x) + BASE.toDouble().pow(5)
        var f = x - floor(x)
        if (n < 1) { n = 1.0; f = 0.0 }
        val out = CharArray(6)
        for (i in 5 downTo 0) {
            out[i] = DIGITS[(n % BASE).toInt()]
            n = floor(n / BASE)
        }
        val s = StringBuilder(String(out))
        repeat(4) {
            f *= BASE
            val d = floor(f)
            s.append(DIGITS[d.toInt()])
            f -= d
        }
        return s.toString().trimEnd('0').ifEmpty { "1" }
    }
}
