package no.northem.screenplaystudio.ui.editor

import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import no.northem.screenplaystudio.data.ElementType
import no.northem.screenplaystudio.data.Query
import no.northem.screenplaystudio.data.Realtime
import no.northem.screenplaystudio.data.RealtimeChange
import no.northem.screenplaystudio.data.Repository
import no.northem.screenplaystudio.data.ScriptElement
import no.northem.screenplaystudio.data.Supabase
import no.northem.screenplaystudio.data.SupabaseException
import no.northem.screenplaystudio.data.SyncQueue
import no.northem.screenplaystudio.data.sync.ScriptOpLog
import no.northem.screenplaystudio.ui.friendly

enum class SaveState { SAVED, SAVING, OFFLINE, ERROR }

/**
 * The editor is a stack of typed elements, not one text field — that's what
 * makes real screenplay formatting possible. Each element knows its margins,
 * casing and what Return creates next, mirroring EditorViewModel.swift and the
 * web editor, so a script flows the same way on every platform.
 *
 * Nothing in the typing path waits on the network: edits land in memory at
 * once and are written behind a short debounce. Offline, writes park in the
 * SyncQueue and replay in order; other people's edits stream in live.
 */
class EditorViewModel(private val scriptId: String) : ViewModel() {

    val elements = mutableStateListOf<ScriptElement>()
    val loading = mutableStateOf(true)
    val error = mutableStateOf<String?>(null)
    val saveState = mutableStateOf(SaveState.SAVED)
    val focusId = mutableStateOf<String?>(null)
    /** Where the caret should land when [focusId] next takes focus. */
    var pendingCaret: Int? = null

    private val pending = mutableMapOf<String, Job>()
    private val cacheKey = Query("elements-$scriptId")

    /**
     * Set when the script syncs through the op log (`sync_mode` dual or log):
     * edits go up as element ops that merge with other devices' offline work
     * instead of row writes. See docs/sync.md.
     */
    private var opLog: ScriptOpLog? = null
    private var opLogJob: Job? = null

    init {
        Supabase.cached(cacheKey, ScriptElement.serializer())?.let {
            elements.addAll(it); loading.value = false
        }
        load()
        viewModelScope.launch {
            Realtime.changes("script_elements", "script_id=eq.$scriptId").collect(::applyLive)
        }
        // Queued offline edits that have since replayed count as saved.
        viewModelScope.launch {
            SyncQueue.pending.collect { if (it.isEmpty() && saveState.value == SaveState.OFFLINE) saveState.value = SaveState.SAVED }
        }
    }

    /**
     * Applies someone else's change. The rule is narrow and strict, as on iOS:
     * never touch the line the caret is in or one with a save of our own still
     * pending — the only two cases where the local copy is newer than the
     * server's. Our own saves echo back too; an echo that matches what's on
     * screen stops at the equality check.
     */
    private fun applyLive(change: RealtimeChange) {
        // On the op log a row event is only a nudge to pull: applying the row
        // here would read as our own edit on the next save.
        if (opLog != null) return scheduleOpLog(400)
        val busy = { id: String -> id == focusId.value || id in pending }
        when (change.kind) {
            RealtimeChange.Kind.INSERT, RealtimeChange.Kind.UPDATE -> {
                val row = change.decoded(ScriptElement.serializer()) ?: return
                if (row.scriptId != scriptId || busy(row.id)) return
                val i = indexOf(row.id)
                when {
                    i < 0 -> insertSorted(row)
                    elements[i] == row -> return
                    elements[i].sortOrder == row.sortOrder -> elements[i] = row
                    else -> { elements.removeAt(i); insertSorted(row) }
                }
            }
            RealtimeChange.Kind.DELETE -> {
                val id = change.recordId ?: return
                if (busy(id)) return
                indexOf(id).takeIf { it >= 0 }?.let { elements.removeAt(it) }
            }
        }
    }

    private fun insertSorted(row: ScriptElement) {
        val at = elements.indexOfFirst { it.sortOrder > row.sortOrder }.takeIf { it >= 0 } ?: elements.size
        elements.add(at, row)
    }

    fun load() = viewModelScope.launch {
        if (opLog != null) { scheduleOpLog(0); loading.value = false; return@launch }
        try {
            val rows = Repository.fetchElements(scriptId)
            Supabase.writeKeyed(cacheKey.table, rows, ScriptElement.serializer())
            // Never clobber a line that's mid-edit.
            if (pending.isEmpty()) {
                elements.clear()
                elements.addAll(rows)
            }
            if (elements.isEmpty()) addFirst()
            error.value = null
            enableOpLogIfNeeded()
        } catch (e: Exception) {
            error.value = friendly(e)
            if (elements.isEmpty()) addFirst()
        } finally {
            loading.value = false
        }
    }

    /** Switch to the op log when the script asks for it, once no row write is pending. */
    private suspend fun enableOpLogIfNeeded() {
        if (opLog != null || !ScriptOpLog.isEnabled(scriptId)) return
        if (pending.isNotEmpty() || SyncQueue.hasPending) return
        val log = ScriptOpLog(scriptId)
        val rows = runCatching { log.activate(elements.toList()) }.getOrNull() ?: return
        if (!log.isReady || pending.isNotEmpty()) return
        opLog = log
        if (rows != elements.toList()) { elements.clear(); elements.addAll(rows) }
    }

    /** Op-log save: diff the rows into ops, push, and take everyone else's changes back. */
    private fun scheduleOpLog(delayMs: Long = 800) {
        val log = opLog ?: return
        opLogJob?.cancel()
        if (log.unsentCount > 0 || delayMs > 400) saveState.value = SaveState.SAVING
        opLogJob = viewModelScope.launch {
            delay(delayMs)
            try {
                val rows = log.sync { elements.toList() }
                if (rows != elements.toList()) {
                    // Keep the list object; swap only lines that changed.
                    if (rows.size == elements.size) rows.forEachIndexed { i, r -> if (elements[i] != r) elements[i] = r }
                    else { elements.clear(); elements.addAll(rows) }
                }
                if (log.client.conflicts.isNotEmpty()) {
                    error.value = "Someone edited the same line while you were offline. Both versions are kept, one after the other."
                    log.client.conflicts.clear()
                }
                Supabase.writeKeyed(cacheKey.table, elements.toList(), ScriptElement.serializer())
                saveState.value = if (log.unsentCount > 0) SaveState.SAVING else SaveState.SAVED
                if (log.unsentCount > 0) scheduleOpLog(1000)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                log.record(elements.toList()) // queued and stored on the device
                saveState.value = if (e is SupabaseException && !e.offline && e.status in 400..499) SaveState.ERROR else SaveState.OFFLINE
                scheduleOpLog(15_000)
            }
        }
    }

    private fun addFirst() {
        val first = ScriptElement(Repository.newElementId(), scriptId, ElementType.SCENE_HEADING.raw, "", 0.0)
        elements.add(first)
        insertRemote(first)
    }

    fun indexOf(id: String) = elements.indexOfFirst { it.id == id }

    fun edit(id: String, content: String) {
        val i = indexOf(id).takeIf { it >= 0 } ?: return
        if (elements[i].content == content) return
        elements[i] = elements[i].copy(content = content)
        scheduleSave(id)
    }

    fun setType(id: String, type: ElementType) {
        val i = indexOf(id).takeIf { it >= 0 } ?: return
        elements[i] = elements[i].copy(elementType = type.raw)
        write { Repository.updateElement(id, type = type.raw) }
    }

    /** Return: split at the caret; the tail becomes the next element. */
    fun split(id: String, before: String, after: String) {
        val i = indexOf(id).takeIf { it >= 0 } ?: return
        val current = elements[i]
        elements[i] = current.copy(content = before)
        scheduleSave(id, immediate = true)
        val next = ScriptElement(
            id = Repository.newElementId(),
            scriptId = scriptId,
            elementType = current.type.nextOnReturn.raw,
            content = after,
            sortOrder = sortOrderAfter(i),
        )
        elements.add(i + 1, next)
        insertRemote(next)
        pendingCaret = 0
        focusId.value = next.id
    }

    /** Backspace at the very start: merge into the element above. */
    fun mergeUp(id: String) {
        val i = indexOf(id).takeIf { it > 0 } ?: return
        val above = elements[i - 1]
        val current = elements[i]
        elements[i - 1] = above.copy(content = above.content + current.content)
        elements.removeAt(i)
        pending.remove(id)?.cancel()
        scheduleSave(above.id, immediate = true)
        write { Repository.deleteElement(id) }
        pendingCaret = above.content.length
        focusId.value = above.id
    }

    fun delete(id: String) {
        val i = indexOf(id).takeIf { it >= 0 } ?: return
        if (elements.size == 1) return edit(id, "")
        elements.removeAt(i)
        pending.remove(id)?.cancel()
        write { Repository.deleteElement(id) }
        focusId.value = elements.getOrNull((i - 1).coerceAtLeast(0))?.id
    }

    private fun sortOrderAfter(index: Int): Double {
        val here = elements[index].sortOrder
        val next = elements.getOrNull(index + 1)?.sortOrder
        return if (next != null && next > here) (here + next) / 2 else here + 1
    }

    private fun insertRemote(element: ScriptElement) = write { Repository.upsertElement(element) }

    private fun scheduleSave(id: String, immediate: Boolean = false) {
        if (opLog != null) return scheduleOpLog(if (immediate) 50 else 800)
        pending[id]?.cancel()
        saveState.value = SaveState.SAVING
        pending[id] = viewModelScope.launch {
            if (!immediate) delay(800)
            val element = elements.firstOrNull { it.id == id } ?: return@launch
            try {
                // Upsert rather than patch: covers a line whose insert hasn't
                // reached the server yet.
                if (Repository.upsertElement(element)) markSaved() else saveState.value = SaveState.OFFLINE
            } catch (e: Exception) {
                saveState.value = SaveState.ERROR
                error.value = friendly(e)
            } finally {
                pending.remove(id)
            }
        }
    }

    /** [block] returns true when the write reached the server, false when it was queued offline. */
    private fun write(block: suspend () -> Boolean) {
        if (opLog != null) return scheduleOpLog(50)
        writeRows(block)
    }

    private fun writeRows(block: suspend () -> Boolean) = viewModelScope.launch {
        saveState.value = SaveState.SAVING
        try { if (block()) markSaved() else saveState.value = SaveState.OFFLINE } catch (e: Exception) {
            saveState.value = if (e is SupabaseException && e.offline) SaveState.OFFLINE else SaveState.ERROR
            error.value = friendly(e)
        }
    }

    private fun markSaved() {
        if (saveState.value == SaveState.OFFLINE && SyncQueue.hasPending) return
        if (pending.isEmpty() || pending.values.all { it.isCompleted }) saveState.value = SaveState.SAVED
    }

    /** Flush anything still waiting on its debounce — on leaving the screen. */
    fun flush() {
        if (opLog != null) return scheduleOpLog(0)
        pending.keys.toList().forEach { scheduleSave(it, immediate = true) }
    }

    val sceneIndex: List<Pair<Int, String>>
        get() = elements.mapIndexedNotNull { i, e -> if (e.type == ElementType.SCENE_HEADING) i to e.content.ifBlank { "Untitled scene" } else null }

    val stats: String
        get() {
            val words = elements.sumOf { e -> e.content.split(Regex("\\s+")).count { it.isNotBlank() } }
            val scenes = elements.count { it.type == ElementType.SCENE_HEADING }
            // ~55 lines a page; a rough but familiar estimate.
            val pages = (elements.size * 1.6 / 55).coerceAtLeast(0.1)
            return "$scenes scenes · $words words · ~${"%.1f".format(pages)} pages"
        }
}
