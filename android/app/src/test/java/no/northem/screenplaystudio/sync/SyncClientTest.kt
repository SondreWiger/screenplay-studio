package no.northem.screenplaystudio.sync

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import no.northem.screenplaystudio.data.sync.LoggedOp
import no.northem.screenplaystudio.data.sync.OpResult
import no.northem.screenplaystudio.data.sync.ScriptOp
import no.northem.screenplaystudio.data.sync.ScriptSyncClient
import no.northem.screenplaystudio.data.sync.SortKeys
import no.northem.screenplaystudio.data.sync.SyncAttrs
import no.northem.screenplaystudio.data.sync.SyncElement
import no.northem.screenplaystudio.data.sync.SyncFields
import no.northem.screenplaystudio.data.sync.SyncJson
import no.northem.screenplaystudio.data.sync.SyncPullResponse
import no.northem.screenplaystudio.data.sync.SyncPushBody
import no.northem.screenplaystudio.data.sync.SyncPushResponse
import no.northem.screenplaystudio.data.sync.SyncSnapshot
import no.northem.screenplaystudio.data.sync.SyncTransport
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.io.IOException

/**
 * The Android op-log client against docs/sync-vectors.json (written by the
 * web's tests) and a naive in-memory server. Plain JVM, no device needed.
 */
class SyncClientTest {
    private val vectors: JsonObject by lazy {
        val path = System.getProperty("syncVectors") ?: listOf("../../docs/sync-vectors.json", "../docs/sync-vectors.json").first { File(it).exists() }
        SyncJson.parseToJsonElement(File(path).readText()).jsonObject
    }

    private fun str(e: Any?) = (e as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

    @Test fun sortKeysMatchTheWeb() {
        for (v in vectors["between"]!!.jsonArray) {
            val (a, b, want) = v.jsonArray.map(::str)
            assertEquals("between($a, $b)", want, SortKeys.between(a, b))
        }
        for (v in vectors["many"]!!.jsonArray) {
            val arr = v.jsonArray
            val want = arr[3].jsonArray.map { it.jsonPrimitive.content }
            assertEquals(want, SortKeys.between(str(arr[0]), str(arr[1]), arr[2].jsonPrimitive.int))
        }
        for (v in vectors["legacy"]!!.jsonArray) {
            val n = v.jsonArray[0].jsonPrimitive.double
            assertEquals("legacy($n)", v.jsonArray[1].jsonPrimitive.content, SortKeys.legacy(n))
        }
        assertTrue(SortKeys.isValid("1V") && !SortKeys.isValid("10") && !SortKeys.isValid(""))
        try { SortKeys.between("2", "1"); fail("out of order must throw") } catch (_: IllegalArgumentException) {}
    }

    @Test fun decodesTheServersAnswer() {
        val push = SyncJson.decodeFromJsonElement(SyncPushResponse.serializer(), vectors["push"]!!)
        assertEquals(7, push.head)
        assertEquals(listOf("conflict", "applied", "conflict", "noop", "rejected"), push.results.map { it.status })
        assertEquals("text", push.ops.first().element?.conflictKind)
        val op = ScriptOp(ScriptOp.EDIT, "x", "e", baseRev = 3, baseContent = "a", content = "b", attrs = SyncAttrs(sceneNumber = "12A"))
        val json = SyncJson.encodeToJsonElement(ScriptOp.serializer(), op).jsonObject
        assertEquals(setOf("kind", "op_id", "element_id", "base_rev", "base_content", "content", "attrs"), json.keys)
        assertEquals(setOf("scene_number"), json["attrs"]!!.jsonObject.keys)
        // An empty line still sends its content.
        val ins = SyncJson.encodeToJsonElement(ScriptOp.serializer(), ScriptOp(ScriptOp.INSERT, "y", "e", sortKey = "V", fields = SyncFields("action", "")))
        assertEquals("", ins.jsonObject["fields"]!!.jsonObject["content"]!!.jsonPrimitive.content)
    }

    /** Applies ops without merging; enough to exercise the client's queue. */
    class FakeServer {
        var head = 0
        val elements = mutableMapOf<String, SyncElement>()
        val log = mutableListOf<LoggedOp>()
        private val seen = mutableSetOf<String>()
        var online = true
        var during: (() -> Unit)? = null

        fun push(body: SyncPushBody): SyncPushResponse {
            if (!online) throw IOException("offline")
            val ops = SyncJson.decodeFromString(SyncPushBody.serializer(), SyncJson.encodeToString(SyncPushBody.serializer(), body)).ops
            val results = mutableListOf<OpResult>()
            for (op in ops) {
                if (op.opId in seen) { results += OpResult(op.opId, "noop"); continue }
                if (op.kind == ScriptOp.DELETE && (op.baseRev ?: -1) < 0) { results += OpResult(op.opId, "rejected"); continue }
                seen += op.opId
                head++
                var status = "applied"
                var el: SyncElement? = elements[op.elementId]
                when (op.kind) {
                    ScriptOp.INSERT -> el = SyncElement.of(op.elementId, op.sortKey!!, head, op.fields!!)
                    ScriptOp.MOVE -> el = el?.copy(sortKey = op.sortKey!!, rev = head)
                    ScriptOp.EDIT -> {
                        val cur = el!!
                        if (cur.rev > op.baseRev!! && op.baseContent != cur.content) status = "conflict"
                        var f = cur.fields.with(op.attrs)
                        if (op.content != null && status == "applied") f = f.copy(content = op.content)
                        el = cur.withFields(f).copy(rev = head)
                    }
                    ScriptOp.DELETE -> el = if (el != null && el.rev > op.baseRev!!) { status = "conflict"; el.copy(rev = head) } else null
                }
                if (el != null) elements[op.elementId] = el else elements.remove(op.elementId)
                log += LoggedOp(head, op.opId, op.kind, op.elementId, status, el)
                results += OpResult(op.opId, status, head)
            }
            val answer = SyncPushResponse(head, results, log.filter { it.seq > body.since }, false)
            during?.invoke(); during = null
            return answer
        }

        fun pull(since: Int): SyncPullResponse {
            if (!online) throw IOException("offline")
            return if (since == 0) SyncPullResponse(head, emptyList(), elements.values.toList())
            else SyncPullResponse(head, log.filter { it.seq > since })
        }
    }

    private class Fake(val s: FakeServer) : SyncTransport {
        override suspend fun push(body: SyncPushBody) = s.push(body)
        override suspend fun pull(since: Int) = s.pull(since)
    }

    private var n = 0
    private val ids = { "id-${++n}" }
    private fun ScriptSyncClient.texts() = elements().map { it.content }
    private fun FakeServer.texts() = ScriptSyncClient.ordered(elements.values).map { it.content }

    @Test fun twoDevicesConvergeAfterOffline() = runBlocking {
        val srv = FakeServer()
        val a = ScriptSyncClient("tablet", Fake(srv), ids)
        val b = ScriptSyncClient("phone", Fake(srv), ids)
        val h = a.insert(null, SyncFields("scene_heading", "INT. CAFE - DAY"))
        val x = a.insert(h, SyncFields("action", "Mai walks in."))
        a.edit(x, "Mai storms in.")
        assertEquals(2, a.queue.size)
        a.sync(); b.sync()
        assertEquals(listOf("INT. CAFE - DAY", "Mai storms in."), b.texts())
        srv.online = false
        b.insert(h, SyncFields("action", "Rain."))
        try { b.sync(); fail("offline sync must throw") } catch (_: IOException) {}
        assertEquals(1, b.queue.size)
        val saved = SyncJson.decodeFromString(SyncSnapshot.serializer(), SyncJson.encodeToString(SyncSnapshot.serializer(), b.snapshot()))
        val b2 = ScriptSyncClient("phone", Fake(srv), ids).apply { load(saved) }
        assertEquals(listOf("INT. CAFE - DAY", "Rain.", "Mai storms in."), b2.texts())
        srv.online = true
        b2.sync(); a.sync()
        assertEquals(srv.texts(), a.texts())
        assertEquals(srv.texts(), b2.texts())
        b2.move(x, null); b2.sync(); a.sync()
        assertEquals("Mai storms in.", a.texts().first())
    }

    @Test fun anEditMadeMidPushIsNotLost() = runBlocking {
        val srv = FakeServer()
        val a = ScriptSyncClient("a", Fake(srv), ids)
        val x = a.insert(null, SyncFields("action", "Mai"))
        srv.during = { a.edit(x, "Mai runs") }
        a.sync()
        assertEquals(1, a.queue.size)
        assertEquals("Mai", a.queue[0].baseContent)
        a.sync()
        assertTrue(a.queue.isEmpty())
        assertEquals(listOf("Mai runs"), srv.texts())
    }

    @Test fun aDeleteMadeMidInsertWaitsForItsRevision() = runBlocking {
        val srv = FakeServer()
        val a = ScriptSyncClient("a", Fake(srv), ids)
        val x = a.insert(null, SyncFields("action", "Gone soon."))
        srv.during = { a.delete(x) }
        a.sync()
        assertEquals(-1, a.queue.first().baseRev)
        a.sync()
        assertTrue(a.queue.isEmpty() && srv.elements.isEmpty() && a.elements().isEmpty())
        assertTrue(a.conflicts.isEmpty())
    }

    @Test fun aLocalLineDeletedBeforeSendingNeverLeaves() {
        val a = ScriptSyncClient("a", Fake(FakeServer()), ids)
        a.delete(a.insert(null, SyncFields("action", "Typo")))
        assertTrue(a.queue.isEmpty())
        assertNull(a.elements().firstOrNull())
    }
}
