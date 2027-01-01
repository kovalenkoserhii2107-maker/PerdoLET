package app.perdolet.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.perdolet.App
import app.perdolet.core.CheckKind
import app.perdolet.core.Fault
import app.perdolet.core.Level
import app.perdolet.data.CarData
import app.perdolet.data.Kind
import kotlinx.coroutines.launch

@Composable
fun FaultsScreen(app: App, nav: Nav, data: CarData) {
    val u = units()
    var ask by remember { mutableStateOf(false) }
    Page(S.faultsList.t(), nav::back, action = { BarIcon(Ic.plus, S.addFault.t()) { nav.push(Screen.FaultEdit()) } }) {
        Group {
            if (data.openFaults.isEmpty()) Item(S.faultsNone.t(), level = Level.OK)
            Rows(data.openFaults.sortedByDescending { faultLevel(it.value) }, 52.dp) { f ->
                Item(faultTitle(f.value), subtitle = listOfNotNull(f.value.code, if (f.value.status == "watching") S.faultWatching.t() else null, u.date(f.value.lastSeenAt ?: f.value.at)).joinToString(", "), level = faultLevel(f.value), onClick = { nav.push(Screen.FaultView(f.id)) })
            }
        }
        Actions {
            MainButton(S.readCodes.t(), quiet = true) { startCheck(app, nav, CheckKind.CODES) }
            if (data.openFaults.any { it.value.code != null }) MainButton(S.clearCodes.t(), quiet = true, danger = true) { ask = true }
        }
        val fixed = data.faults.filter { it.value.status == "resolved" }
        if (fixed.isNotEmpty()) Group(S.faultResolved.t()) { Rows(fixed, 52.dp) { f -> Item(faultTitle(f.value), subtitle = listOfNotNull(f.value.code, u.date(f.value.lastSeenAt ?: f.value.at)).joinToString(", "), level = Level.OK, onClick = { nav.push(Screen.FaultView(f.id)) }) } }
    }
    if (ask) Confirm(S.clearAsk.t(), S.clearNote.t(), S.clearGo.t(), onDismiss = { ask = false }) { withCar(app, nav) { app.link.clearCodes(data.openFaults.mapNotNull { it.value.ecu }.toSet()) } }
}

@Composable
fun FaultScreen(app: App, nav: Nav, data: CarData, id: String) {
    val p = LocalPalette.current
    val u = units()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var ask by remember { mutableStateOf<String?>(null) }
    val item = data.faults.firstOrNull { it.id == id }
    val f = item?.value
    Page(f?.let { faultTitle(it) }.orEmpty(), nav::back, action = { if (f?.manual == true) BarButton(S.edit.t(), onClick = { nav.push(Screen.FaultEdit(id)) }) }) {
        if (f == null) return@Page
        Row(Modifier.padding(horizontal = 20.dp).padding(bottom = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            LevelIcon(faultLevel(f)); Spacer(Modifier.padding(start = 10.dp))
            Txt(when (f.status) { "resolved" -> S.faultResolved; "watching" -> S.faultWatching; else -> S.faultActive }.t(), Type.head, p.level(faultLevel(f)))
        }
        val text = f.code?.let { Codes.describe(it, f.ecu) }
        val steps = if (f.guide == "washer") Codes.washer.t() else text?.advice?.t()
        if (steps != null) Group(S.whatToDo.t()) { Txt(steps, modifier = Modifier.padding(16.dp)) }
        if (!f.notes.isNullOrBlank()) Group(S.notes.t()) { Txt(f.notes!!, modifier = Modifier.padding(16.dp)) }
        Group {
            val rows = listOfNotNull(
                f.code?.let { S.codeOne.t() to it }, f.ecu?.let { S.inUnit.t() to Labels.unit(it).t() },
                S.firstSeen.t() to u.date(f.firstSeenAt ?: f.at), f.lastSeenAt?.let { S.lastSeen.t() to u.date(it) },
            )
            Rows(rows) { (n, v) -> Item(n, value = v) }
            text?.original?.let { Line(); Item(S.original.t(), subtitle = it) }
        }
        Actions {
            f.code?.let { code -> MainButton(S.searchCode.t(), quiet = true) { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + Uri.encode("Mitsubishi Outlander PHEV $code")))) } }
            val open = f.status != "resolved"
            MainButton((if (open) S.markResolved else S.markActive).t(), quiet = true) { scope.launch { app.garage.save(Kind.FAULT, f.copy(status = if (open) "resolved" else "active"), id) } }
            if (open && f.ecu != null) MainButton(S.clearCodes.t(), quiet = true, danger = true) { ask = "clear" }
            if (f.manual) MainButton(S.delete.t(), quiet = true, danger = true) { ask = "delete" }
        }
    }
    if (ask == "clear") Confirm(S.clearAsk.t(), S.clearNote.t(), S.clearGo.t(), onDismiss = { ask = null }) { withCar(app, nav) { app.link.clearCodes(setOfNotNull(f?.ecu)) } }
    if (ask == "delete") Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = null }) { scope.launch { app.garage.delete(id) }; nav.back() }
}

@Composable
fun FaultEditScreen(app: App, nav: Nav, data: CarData, id: String?) {
    val scope = rememberCoroutineScope()
    val old = data.faults.firstOrNull { it.id == id }?.value
    var title by rememberSaveable { mutableStateOf(old?.title.orEmpty()) }
    var notes by rememberSaveable { mutableStateOf(old?.notes.orEmpty()) }
    val now = System.currentTimeMillis()
    Form((if (old == null) S.addFault else S.edit).t(), nav, title.isNotBlank(), {
        scope.launch {
            val f = (old ?: Fault(at = now, firstSeenAt = now, manual = true)).copy(title = title.trim(), notes = notes.trim().ifEmpty { null })
            if (id == null) app.garage.save(Kind.FAULT, f) else app.garage.save(Kind.FAULT, f, id)
        }
        nav.back()
    }) { Group { Field(S.faultTitle.t(), title, { title = it }); Line(); Field(S.faultNotes.t(), notes, { notes = it }, multiline = true) } }
}

/** Every form has the same bar: cancel on the left, save on the right. */
@Composable
fun Form(title: String, nav: Nav, canSave: Boolean = true, onSave: () -> Unit, content: @Composable () -> Unit) =
    Page(title, nav::back, backLabel = S.cancel.t(), action = { BarButton(S.save.t(), onClick = onSave, enabled = canSave, strong = true) }) { Column { content() } }
