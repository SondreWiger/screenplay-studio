package no.northem.screenplaystudio.data.sync

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import no.northem.screenplaystudio.data.Query
import no.northem.screenplaystudio.data.ScriptElement
import no.northem.screenplaystudio.data.Supabase
import java.io.File
import java.util.UUID

/**
 * Connects the editor to the op log for scripts whose `sync_mode` is `dual`
 * or `log`. The editor keeps working with [ScriptElement] rows; this turns its
 * changes into element ops and the synced state back into rows. Scripts in
 * `legacy` mode never touch it. Mirrors src/lib/sync/bridge.ts and
 * ScriptOpLog.swift. Use from the main thread.
 */
class ScriptOpLog(
    val scriptId: String,
    transport: SyncTransport = HttpSyncTransport(scriptId),
    private val dir: File = Supabase.syncDir,
) {
    val client = ScriptSyncClient(deviceId(dir), transport)
    /** The rows as the op log last saw them; the next diff starts here. */
    private var synced: List<ScriptElement> = emptyList()
    private val file get() = File(dir, scriptId.replace("/", "_") + ".json")

    init {
        runCatching { client.load(SyncJson.decodeFromString(SyncSnapshot.serializer(), file.readText())) }
        client.onChange = { save() }
    }

    /** True once this device holds the script's log state. Until then the editor saves rows, which the database logs too. */
    val isReady get() = client.head > 0 || client.hasUnsentChanges
    val unsentCount get() = client.queue.size

    /** Catch up with the server (a full snapshot on first use) and return the rows to show. Call with no unsent row writes. */
    suspend fun activate(current: List<ScriptElement>): List<ScriptElement> {
        try { client.sync() } catch (e: Exception) { if (!isReady) throw e }
        return rows(current).also { synced = it }
    }

    /** Queue ops for whatever changed since the last call: deletes, inserts, edits, then moves. */
    fun record(next: List<ScriptElement>) {
        val before = synced.associateBy { it.id }
        val nextIds = next.map { it.id }.toSet()
        synced.filter { it.id !in nextIds }.forEach { client.delete(it.id) }
        next.forEachIndexed { i, e ->
            val old = before[e.id]
            val after = next.getOrNull(i - 1)?.id
            if (old == null) { client.insert(after, fieldsOf(e), e.id); return@forEachIndexed }
            val content = e.content.takeIf { it != old.content }
            val attrs = attrsChanged(old, e)
            if (content != null || attrs != null) client.edit(e.id, content, attrs)
        }
        next.forEachIndexed { i, e ->
            if (e.id !in before) return@forEachIndexed
            val view = client.elements()
            val at = view.indexOfFirst { it.id == e.id }
            if (at < 0) return@forEachIndexed
            val want = next.getOrNull(i - 1)?.id
            val have = view.getOrNull(at - 1)?.id
            if (want != have) client.move(e.id, want)
        }
        synced = next
    }

    /** Rows for the editor in script order. */
    fun rows(current: List<ScriptElement>): List<ScriptElement> {
        val byId = current.associateBy { it.id }
        return client.elements().mapIndexed { i, s ->
            (byId[s.id] ?: ScriptElement(s.id, scriptId, s.elementType)).copy(
                elementType = s.elementType, content = s.content, sceneNumber = s.sceneNumber, sortOrder = i.toDouble(),
            )
        }
    }

    /** Send what's queued and catch up; typing that happened meanwhile is recorded, never dropped. */
    suspend fun sync(current: () -> List<ScriptElement>): List<ScriptElement> {
        record(current())
        client.sync()
        record(current())
        return rows(current()).also { synced = it }
    }

    private fun save() {
        val text = SyncJson.encodeToString(SyncSnapshot.serializer(), client.snapshot())
        runCatching {
            val tmp = File(dir, file.name + ".tmp")
            tmp.writeText(text)
            tmp.renameTo(file)
        }
    }

    companion object {
        fun fieldsOf(e: ScriptElement) = SyncFields(e.elementType, e.content, e.sceneNumber)

        fun attrsChanged(a: ScriptElement, b: ScriptElement): SyncAttrs? {
            if (a.elementType == b.elementType && a.sceneNumber == b.sceneNumber) return null
            return SyncAttrs(
                elementType = b.elementType.takeIf { it != a.elementType },
                sceneNumber = if (a.sceneNumber != b.sceneNumber) b.sceneNumber ?: "" else null,
            )
        }

        /** Whether this script syncs through the op log. False when the column isn't there yet or the request fails. */
        suspend fun isEnabled(scriptId: String): Boolean = runCatching {
            val raw = Supabase.execute(Query("scripts").select("sync_mode").eq("id", scriptId).limit(1))
            raw.contains("\"dual\"") || raw.contains("\"log\"")
        }.getOrDefault(false)

        /** One id per install, so the server can tell this device's ops apart. */
        fun deviceId(dir: File): String {
            val f = File(dir, "device-id")
            runCatching { f.readText().trim() }.getOrNull()?.takeIf { it.isNotEmpty() }?.let { return it }
            val id = "android-${UUID.randomUUID()}"
            runCatching { dir.mkdirs(); f.writeText(id) }
            return id
        }
    }
}

/** `/api/sync/scripts/:id` on the website, signed in with the Supabase token. */
class HttpSyncTransport(private val scriptId: String) : SyncTransport {
    override suspend fun push(body: SyncPushBody): SyncPushResponse = withContext(Dispatchers.IO) {
        val raw = Supabase.site("/api/sync/scripts/$scriptId", SyncJson.encodeToString(SyncPushBody.serializer(), body))
        SyncJson.decodeFromString(SyncPushResponse.serializer(), raw)
    }

    override suspend fun pull(since: Int): SyncPullResponse = withContext(Dispatchers.IO) {
        SyncJson.decodeFromString(SyncPullResponse.serializer(), Supabase.site("/api/sync/scripts/$scriptId?since=$since"))
    }
}
