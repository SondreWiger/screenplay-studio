package no.northem.screenplaystudio.ui.sides

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.compose.material3.ExperimentalMaterial3Api
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import no.northem.screenplaystudio.data.Query
import no.northem.screenplaystudio.data.Supabase
import no.northem.screenplaystudio.ui.SSTopBar
import no.northem.screenplaystudio.ui.components.EmptyState
import no.northem.screenplaystudio.ui.components.SSCard
import no.northem.screenplaystudio.ui.components.SkeletonList
import no.northem.screenplaystudio.ui.friendly
import no.northem.screenplaystudio.ui.theme.SS
import java.io.File
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Sides the production sent: a shoot day's pages, other scenes struck through. */
@Serializable
data class SidesIssue(
    val id: String,
    val label: String,
    @SerialName("shoot_date") val shootDate: String? = null,
    @SerialName("scene_numbers") val sceneNumbers: List<String> = emptyList(),
    @SerialName("page_labels") val pageLabels: List<String> = emptyList(),
    val notes: String? = null,
) {
    val isToday get() = shootDate == LocalDate.now().toString()
    val dateText: String
        get() = shootDate?.let { runCatching { LocalDate.parse(it).format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault())) }.getOrNull() } ?: "Date TBC"
}

class SidesViewModel(private val projectId: String) : ViewModel() {
    private val query = Query("sides_issues").select("id,label,shoot_date,scene_numbers,page_labels,notes")
        .eq("project_id", projectId).order("created_at", ascending = false).limit(50)
    val issues = MutableStateFlow(Supabase.cached(query, SidesIssue.serializer()))
    val error = MutableStateFlow<String?>(null)

    init { refresh() }

    fun refresh() = viewModelScope.launch {
        runCatching { issues.value = Supabase.select(query, SidesIssue.serializer()); error.value = null }
            .onFailure { error.value = friendly(it); if (issues.value == null) issues.value = emptyList() }
    }
}

/** Fresh pages from the server, else the copy kept on the device (files, not cache: it must open on set). */
private suspend fun sidesPdf(id: String): File {
    val dir = File(Supabase.syncDir.parentFile, "sides").apply { mkdirs() }
    val file = File(dir, "${id.replace("/", "_")}.pdf")
    return try {
        val bytes = Supabase.siteBytes("/api/sides/$id")
        withContext(Dispatchers.IO) { File(dir, "${file.name}.tmp").apply { writeBytes(bytes) }.renameTo(file) }
        file
    } catch (e: Exception) {
        if (file.exists()) file else throw e
    }
}

private suspend fun renderPages(file: File, width: Int): List<Bitmap> = withContext(Dispatchers.IO) {
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
        PdfRenderer(fd).use { pdf ->
            (0 until pdf.pageCount).map { i ->
                pdf.openPage(i).use { page ->
                    val height = (width.toFloat() * page.height / page.width).toInt()
                    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
                        it.eraseColor(AndroidColor.WHITE)
                        page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SidesScreen(projectId: String, onBack: () -> Unit) {
    val vm: SidesViewModel = viewModel(key = "sides-$projectId") { SidesViewModel(projectId) }
    val issues by vm.issues.collectAsStateWithLifecycle()
    val error by vm.error.collectAsStateWithLifecycle()
    var open by remember { mutableStateOf<SidesIssue?>(null) }

    open?.let { return SidesPdfScreen(it) { open = null } }

    Scaffold(containerColor = SS.background, topBar = { SSTopBar("Sides", onBack) }) { padding ->
        PullToRefreshBox(false, { vm.refresh() }, Modifier.fillMaxSize().padding(padding)) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(SS.screenPadding, 4.dp, SS.screenPadding, 120.dp),
                verticalArrangement = Arrangement.spacedBy(SS.rowSpacing),
            ) {
                error?.let { item { Text(it, color = SS.warning) } }
                val list = issues
                when {
                    list == null -> item { SkeletonList(3) }
                    list.isEmpty() -> item {
                        EmptyState(Icons.Outlined.Description, "No sides yet", "When the production sends sides for a shoot day, they appear here.")
                    }
                    else -> items(list.filter { it.isToday } + list.filterNot { it.isToday }, key = { it.id }) { s ->
                        SSCard(onClick = { open = s }) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                if (s.isToday) Text("TODAY", style = MaterialTheme.typography.labelSmall, color = SS.accent)
                                Text(s.label, style = MaterialTheme.typography.titleMedium, color = SS.textPrimary)
                            }
                            Text(
                                "${s.dateText} · Sc. ${s.sceneNumbers.joinToString(", ")} · pp. ${s.pageLabels.joinToString(", ")}",
                                style = MaterialTheme.typography.bodySmall, color = SS.textSecondary, maxLines = 2,
                            )
                            s.notes?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = SS.textTertiary, maxLines = 3) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SidesPdfScreen(issue: SidesIssue, onBack: () -> Unit) {
    var pages by remember { mutableStateOf<List<Bitmap>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler(onBack = onBack)
    LaunchedEffect(issue.id) {
        try { pages = renderPages(sidesPdf(issue.id), 1400) } catch (e: Exception) { error = friendly(e) }
    }
    Scaffold(containerColor = SS.background, topBar = { SSTopBar(issue.label, onBack, subtitle = issue.dateText) }) { padding ->
        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.TopCenter) {
            val list = pages
            when {
                error != null -> EmptyState(Icons.Outlined.Description, "Can't open these sides", error!!)
                list == null -> CircularProgressIndicator(Modifier.padding(40.dp))
                else -> LazyColumn(
                    Modifier.widthIn(max = 820.dp).fillMaxSize(),
                    contentPadding = PaddingValues(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(list) { bmp ->
                        Image(bmp.asImageBitmap(), contentDescription = "Page", Modifier.fillMaxWidth().background(Color.White), contentScale = ContentScale.FillWidth)
                    }
                }
            }
        }
    }
}
