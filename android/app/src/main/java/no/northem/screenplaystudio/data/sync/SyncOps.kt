package no.northem.screenplaystudio.data.sync

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// The script operation log, as the Android app speaks it. Same JSON as
// src/lib/sync/ops.ts; the web route is /api/sync/scripts/:id. See docs/sync.md.

val SyncJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false // unset fields are left out, like the web's undefined
    encodeDefaults = true
}

/** The fields of an element that sync. Raw strings, so newer types survive older apps. */
@Serializable
data class SyncFields(
    @SerialName("element_type") val elementType: String,
    val content: String,
    @SerialName("scene_number") val sceneNumber: String? = null,
    @SerialName("is_omitted") val isOmitted: Boolean? = null,
    @SerialName("is_revised") val isRevised: Boolean? = null,
    @SerialName("revision_color") val revisionColor: String? = null,
    val metadata: JsonObject? = null,
) {
    /** Attribute edits laid over these fields (the web's `{ ...fields, ...attrs }`). */
    fun with(a: SyncAttrs?): SyncFields = if (a == null) this else copy(
        elementType = a.elementType ?: elementType,
        sceneNumber = a.sceneNumber ?: sceneNumber,
        isOmitted = a.isOmitted ?: isOmitted,
        isRevised = a.isRevised ?: isRevised,
        revisionColor = a.revisionColor ?: revisionColor,
        metadata = a.metadata ?: metadata,
    )
}

/** Attribute changes in an edit. Null means unchanged. */
@Serializable
data class SyncAttrs(
    @SerialName("element_type") val elementType: String? = null,
    @SerialName("scene_number") val sceneNumber: String? = null,
    @SerialName("is_omitted") val isOmitted: Boolean? = null,
    @SerialName("is_revised") val isRevised: Boolean? = null,
    @SerialName("revision_color") val revisionColor: String? = null,
    val metadata: JsonObject? = null,
) {
    fun over(old: SyncAttrs?): SyncAttrs = if (old == null) this else SyncAttrs(
        elementType ?: old.elementType, sceneNumber ?: old.sceneNumber, isOmitted ?: old.isOmitted,
        isRevised ?: old.isRevised, revisionColor ?: old.revisionColor, metadata ?: old.metadata,
    )
}

/**
 * One operation on one element: a flat class rather than a sealed hierarchy,
 * so it encodes to exactly the web's JSON and the queue can fold later
 * keystrokes into it.
 */
@Serializable
data class ScriptOp(
    val kind: String, // insert | edit | move | delete
    @SerialName("op_id") val opId: String,
    @SerialName("element_id") val elementId: String,
    @SerialName("sort_key") val sortKey: String? = null,
    val fields: SyncFields? = null,
    /** -1 on a delete still waiting for the server to answer for the element. */
    @SerialName("base_rev") val baseRev: Int? = null,
    @SerialName("base_content") val baseContent: String? = null,
    val content: String? = null,
    val attrs: SyncAttrs? = null,
) {
    companion object {
        const val INSERT = "insert"; const val EDIT = "edit"; const val MOVE = "move"; const val DELETE = "delete"
    }
}

/** The server's state of one element (fields flat beside id, sort_key and rev). */
@Serializable
data class SyncElement(
    val id: String,
    @SerialName("sort_key") val sortKey: String,
    val rev: Int,
    @SerialName("element_type") val elementType: String,
    val content: String,
    @SerialName("scene_number") val sceneNumber: String? = null,
    @SerialName("is_omitted") val isOmitted: Boolean? = null,
    @SerialName("is_revised") val isRevised: Boolean? = null,
    @SerialName("revision_color") val revisionColor: String? = null,
    val metadata: JsonObject? = null,
) {
    val fields get() = SyncFields(elementType, content, sceneNumber, isOmitted, isRevised, revisionColor, metadata)

    fun withFields(f: SyncFields) = copy(
        elementType = f.elementType, content = f.content, sceneNumber = f.sceneNumber, isOmitted = f.isOmitted,
        isRevised = f.isRevised, revisionColor = f.revisionColor, metadata = f.metadata,
    )

    /** Set by the server when sync kept two versions of a line. */
    val conflictKind: String?
        get() = (metadata?.get("sync_conflict") as? JsonObject)?.get("kind")?.let { (it as? JsonPrimitive)?.content }

    companion object {
        fun of(id: String, sortKey: String, rev: Int, f: SyncFields) =
            SyncElement(id, sortKey, rev, f.elementType, f.content, f.sceneNumber, f.isOmitted, f.isRevised, f.revisionColor, f.metadata)
    }
}

@Serializable
data class OpResult(
    @SerialName("op_id") val opId: String,
    /** applied, merged, conflict, noop or rejected. */
    val status: String,
    val seq: Int? = null,
    val reason: String? = null,
    @SerialName("conflict_element_id") val conflictElementId: String? = null,
)

/** One row of the log. Devices apply [element] (the state after the op), not the raw op. */
@Serializable
data class LoggedOp(
    val seq: Int,
    @SerialName("op_id") val opId: String,
    val kind: String,
    @SerialName("element_id") val elementId: String,
    val status: String,
    val element: SyncElement? = null,
)

@Serializable
data class SyncPushBody(@SerialName("client_id") val clientId: String, val ops: List<ScriptOp>, val since: Int)

@Serializable
data class SyncPushResponse(val head: Int, val results: List<OpResult>, val ops: List<LoggedOp>, val more: Boolean = false)

@Serializable
data class SyncPullResponse(val head: Int, val ops: List<LoggedOp>, val snapshot: List<SyncElement>? = null, val more: Boolean = false)

/** What a device keeps between launches: confirmed state plus unsent ops. */
@Serializable
data class SyncSnapshot(val head: Int, val elements: List<SyncElement>, val queue: List<ScriptOp>)
