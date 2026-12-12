package no.northem.screenplaystudio.data.sync

import java.util.UUID

/** How the client reaches the server. [HttpSyncTransport] in the app, a fake in tests. */
interface SyncTransport {
    suspend fun push(body: SyncPushBody): SyncPushResponse
    suspend fun pull(since: Int): SyncPullResponse
}

/**
 * Device side of the op log: the same steps as the web's ScriptSyncClient
 * (src/lib/sync/client.ts) and ScriptSyncClient.swift, so a phone, an iPad
 * and a browser editing the same script converge. Not thread-safe: use it
 * from one thread (the main thread in the app).
 *
 * - Every local change is applied at once and queued as an op.
 * - The queue keeps one edit per element and remembers the text the first
 *   queued edit was based on, so the server can merge three ways.
 * - [sync] sends the queue and catches up from the log in one round trip.
 *   Ops stay queued until the server has answered for them, so losing signal
 *   mid-push loses nothing; the server ignores op_ids it has seen.
 * - An op on its way to the server is never changed. A change made meanwhile
 *   becomes a new op: an edit is based on the text that was sent, and a delete
 *   waits for the server's answer to learn the element's revision.
 */
class ScriptSyncClient(
    val clientId: String,
    private val transport: SyncTransport,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    var head = 0
        private set
    /** Confirmed server state. */
    private var base = mutableMapOf<String, SyncElement>()
    val queue = mutableListOf<ScriptOp>()
    /** op_ids sent and not yet answered. */
    private val inflight = mutableSetOf<String>()
    private var counter = 0
    private var syncing = false
    /** Ops the server kept both versions of, or refused. */
    val conflicts = mutableListOf<OpResult>()
    var onChange: (() -> Unit)? = null

    fun load(s: SyncSnapshot) {
        head = s.head
        base = s.elements.associateBy { it.id }.toMutableMap()
        queue.clear(); queue.addAll(s.queue)
    }

    fun snapshot() = SyncSnapshot(head, base.values.toList(), queue.toList())

    val hasUnsentChanges get() = queue.isNotEmpty()

    /** Server state with the local queue on top: what the editor shows, in script order. */
    fun elements(): List<SyncElement> {
        val view = LinkedHashMap(base)
        for (op in queue) {
            val cur = view[op.elementId]
            when (op.kind) {
                ScriptOp.INSERT -> view[op.elementId] = SyncElement.of(op.elementId, op.sortKey!!, 0, op.fields!!)
                ScriptOp.DELETE -> view.remove(op.elementId)
                ScriptOp.MOVE -> if (cur != null) view[cur.id] = cur.copy(sortKey = op.sortKey!!)
                ScriptOp.EDIT -> if (cur != null) {
                    var f = cur.fields.with(op.attrs)
                    if (op.content != null) f = f.copy(content = op.content)
                    view[cur.id] = cur.withFields(f)
                }
            }
        }
        return ordered(view.values)
    }

    private fun nextOpId(): String {
        counter++
        return "$clientId:${System.currentTimeMillis().toString(36)}:${counter.toString(36)}:${newId().take(8)}"
    }

    private fun isInflight(op: ScriptOp) = op.opId in inflight

    /** Index of the queued, not yet sent op of this kind for this element, or -1. */
    private fun openOp(kind: String, id: String) = queue.indexOfFirst { it.kind == kind && it.elementId == id && !isInflight(it) }

    private fun keyAfter(afterId: String?, els: List<SyncElement>): String {
        val i = if (afterId == null) -1 else els.indexOfFirst { it.id == afterId }
        return SortKeys.between(els.getOrNull(i)?.sortKey, els.getOrNull(i + 1)?.sortKey)
    }

    /** Insert after [afterId] (null = at the start). Returns the new element id. */
    fun insert(afterId: String?, fields: SyncFields, id: String = newId()): String {
        val key = keyAfter(afterId, elements())
        queue += ScriptOp(ScriptOp.INSERT, nextOpId(), id, sortKey = key, fields = fields)
        onChange?.invoke()
        return id
    }

    /** The text of the latest queued op for this element, if any carries one. */
    private fun queuedText(id: String): String? {
        for (op in queue.asReversed()) {
            if (op.elementId != id) continue
            if (op.kind == ScriptOp.INSERT) return op.fields?.content
            if (op.kind == ScriptOp.EDIT && op.content != null) return op.content
        }
        return null
    }

    fun edit(id: String, content: String? = null, attrs: SyncAttrs? = null) {
        val ins = openOp(ScriptOp.INSERT, id)
        val ed = openOp(ScriptOp.EDIT, id)
        when {
            ins >= 0 -> {
                // Not on the server yet: fold the edit into the insert.
                var f = queue[ins].fields!!.with(attrs)
                if (content != null) f = f.copy(content = content)
                queue[ins] = queue[ins].copy(fields = f)
            }
            ed >= 0 -> queue[ed] = queue[ed].copy(
                content = content ?: queue[ed].content,
                attrs = attrs?.over(queue[ed].attrs) ?: queue[ed].attrs,
            )
            else -> {
                val b = base[id]
                val sent = queue.any { it.elementId == id && isInflight(it) }
                if (b == null && !sent) return
                // Based on what this device last sent, so the server's three-way
                // merge sees our own earlier text as the common ancestor.
                queue += ScriptOp(ScriptOp.EDIT, nextOpId(), id, baseRev = b?.rev ?: 0,
                    baseContent = queuedText(id) ?: b?.content, content = content, attrs = attrs)
            }
        }
        onChange?.invoke()
    }

    /** Move [id] to just after [afterId] (null = to the start). */
    fun move(id: String, afterId: String?) {
        val key = keyAfter(afterId, elements().filter { it.id != id })
        val ins = openOp(ScriptOp.INSERT, id)
        if (ins >= 0) queue[ins] = queue[ins].copy(sortKey = key)
        else {
            queue.removeAll { it.kind == ScriptOp.MOVE && it.elementId == id && !isInflight(it) }
            queue += ScriptOp(ScriptOp.MOVE, nextOpId(), id, sortKey = key)
        }
        onChange?.invoke()
    }

    fun delete(id: String) {
        val b = base[id]
        val sent = queue.any { it.elementId == id && isInflight(it) }
        val localOnly = openOp(ScriptOp.INSERT, id) >= 0
        if (!localOnly && b == null && !sent) return
        queue.removeAll { it.elementId == id && !isInflight(it) }
        // An element the server is still creating gets its revision once it answers.
        if (!localOnly) queue += ScriptOp(ScriptOp.DELETE, nextOpId(), id, baseRev = if (sent) -1 else b!!.rev)
        onChange?.invoke()
    }

    /** The ops to send now. A delete still waiting for a revision goes once nothing earlier for its element is in the batch. */
    private fun outgoing(): List<ScriptOp> {
        val out = mutableListOf<ScriptOp>()
        val touched = mutableSetOf<String>()
        for (i in queue.indices) {
            var op = queue[i]
            if (op.kind == ScriptOp.DELETE && (op.baseRev ?: 0) < 0) {
                if (op.elementId in touched) break
                op = op.copy(baseRev = base[op.elementId]?.rev ?: 0)
                queue[i] = op
            }
            touched += op.elementId
            out += op
        }
        return out
    }

    private fun apply(rows: List<LoggedOp>) {
        val fresh = rows.filter { it.seq > head }.sortedBy { it.seq }
        if (fresh.isEmpty()) return
        for (r in fresh) if (r.element != null) base[r.elementId] = r.element else base.remove(r.elementId)
        head = maxOf(head, fresh.last().seq)
    }

    /**
     * Send the queue and catch up. Safe to call any time; throws when offline.
     * A call while another is running returns at once.
     */
    suspend fun sync() {
        if (syncing) return
        syncing = true
        try {
            if (head == 0 && base.isEmpty()) {
                val first = transport.pull(0)
                first.snapshot?.let { snap -> base = snap.associateBy { it.id }.toMutableMap() }
                head = first.head
            }
            if (queue.isNotEmpty()) {
                val sent = outgoing()
                sent.forEach { inflight += it.opId }
                val res = try {
                    transport.push(SyncPushBody(clientId, sent, head))
                } finally {
                    sent.forEach { inflight -= it.opId }
                }
                apply(res.ops)
                val answered = res.results.map { it.opId }.toSet()
                queue.removeAll { it.opId in answered }
                conflicts += res.results.filter { it.status == "conflict" || it.status == "rejected" }
                if (res.more) catchUp()
            } else {
                catchUp()
            }
        } finally {
            syncing = false
        }
        onChange?.invoke()
    }

    private suspend fun catchUp() {
        while (true) {
            val res = transport.pull(head)
            apply(res.ops)
            if (!res.more) { head = maxOf(head, res.head); break }
        }
    }

    companion object {
        fun ordered(els: Collection<SyncElement>): List<SyncElement> =
            els.sortedWith(compareBy<SyncElement> { it.sortKey }.thenBy { it.id })
    }
}
