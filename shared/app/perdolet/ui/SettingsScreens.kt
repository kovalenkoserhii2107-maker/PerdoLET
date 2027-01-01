package app.perdolet.ui

import androidx.compose.foundation.layout.Arrangement
import app.perdolet.data.SERVER_URL
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.perdolet.App
import app.perdolet.core.*
import app.perdolet.data.*
import app.perdolet.link.JobState
import kotlinx.coroutines.launch
import app.perdolet.core.IOException

@Composable
fun SettingsTab(app: App, nav: Nav, data: CarData, onLanguage: (Lang) -> Unit) {
    val prefs = LocalPrefs.current
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    Page(S.tabSettings.t()) {
        if (prefs.demo) DemoBanner(app)
        else Group(S.carSection.t()) {
            val cars = data.vehicles.filter { !it.value.isDemo }
            Rows(cars, 54.dp) { v ->
                if (v.id == prefs.vehicleId) Item(v.value.name, subtitle = listOf(v.value.model, v.value.year.toString()).joinToString(", "), onClick = { nav.push(Screen.VehicleEdit(v.id)) })
                else Item(v.value.name, subtitle = v.value.year.toString(), value = S.switchCar.t(), valueColor = p.accent, onClick = { app.settings.update { it.copy(vehicleId = v.id) } }, chevron = false)
            }
            if (cars.isNotEmpty()) Line()
            Item(S.addCar.t(), titleColor = p.accent, onClick = { nav.push(Screen.VehicleEdit()) }, chevron = false)
        }
        if (!prefs.demo) Group(S.cloud.t()) {
            val (text, level) = syncText(app)
            Item(if (prefs.joined) prefs.garageName.ifBlank { S.cloud.t() } else S.cloudJoin.t(), subtitle = text, level = level, onClick = { nav.push(if (prefs.joined) Screen.Cloud else Screen.JoinCloud) })
            if (prefs.joined) { Line(); Item(S.assistants.t(), subtitle = "Claude, ChatGPT, Gemini", onClick = { nav.push(Screen.Assistants) }) }
        }
        if (readsCar || prefs.demo) Group { Item(S.adapter.t(), onClick = { nav.push(Screen.Adapter) }) }
        UpdateGroup(app)
        Group(S.general.t()) {
            Txt(S.language.t(), Type.note, p.dim, Modifier.padding(start = 16.dp, top = 12.dp))
            Segmented(Lang.entries.map { it to it.label }, prefs.lang, Modifier.padding(horizontal = 16.dp, vertical = 8.dp), onLanguage)
            Txt(S.distanceUnits.t(), Type.note, p.dim, Modifier.padding(start = 16.dp, top = 6.dp))
            Segmented(listOf(false to S.unitsKm.t(), true to S.unitsMi.t()), prefs.miles, Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) { m -> app.settings.update { it.copy(miles = m) } }
            Txt(S.currency.t(), Type.note, p.dim, Modifier.padding(start = 16.dp, top = 6.dp))
            Segmented(Units.SIGNS.map { (k, s) -> k to s }, prefs.currency, Modifier.padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 14.dp)) { c -> app.settings.update { it.copy(currency = c) } }
        }
        Group {
            if (!prefs.demo) { Item(S.demoOpen.t(), onClick = { scope.launch { Demo.enter(app); nav.home(); nav.tab = 0 } }, chevron = false, titleColor = p.accent); Line() }
            Item(S.about.t(), onClick = { nav.push(Screen.About) })
        }
    }
}

@Composable
private fun syncText(app: App): Pair<String, Level> {
    val prefs = LocalPrefs.current
    val state by app.sync.state.collectAsStateWithLifecycle()
    val waiting by remember { app.db.records().observeDirtyCount() }.collectAsStateWithLifecycle(0)
    return when {
        state == SyncState.REMOVED && !prefs.joined -> S.syncRemoved.t() to Level.BAD
        !prefs.joined -> S.cloudOff.t() to Level.WATCH
        state == SyncState.RUNNING -> S.syncing.t() to Level.INFO
        waiting > 0 -> (if (state == SyncState.OFFLINE) S.syncOffline.t() else S.syncWaiting.t(waiting)) to Level.WATCH
        prefs.lastSync > 0 -> S.synced.t(units().dateTime(prefs.lastSync)) to Level.OK
        else -> S.syncOffline.t() to Level.WATCH
    }
}

@Composable
private fun UpdateGroup(app: App) {
    val state by app.updates.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val go = rememberInstaller(app)
    val u = units()
    Group {
        when (val s = state) {
            is UpdateState.Available -> { Item(S.updateReady.t(s.release.versionName), subtitle = s.release.notes[LocalPrefs.current.lang.tag]?.joinToString("\n")); Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp)) { MainButton(S.updateGo.t()) { go(s.release) } } }
            is UpdateState.Downloading -> Item(S.updateDownloading.t(s.release.versionName), value = "${u.number(s.fraction * 100.0)} %", below = { Progress(s.fraction, LocalPalette.current.accent, Modifier.padding(top = 8.dp)) })
            is UpdateState.Installing -> Item(S.updateInstalling.t())
            is UpdateState.Failed -> Item(S.updateFailed.t(), level = Level.WATCH, onClick = { go(s.release) })
            else -> Item(
                S.updateCheck.t(), value = APP_VERSION, titleColor = LocalPalette.current.accent, chevron = false, onClick = { scope.launch { app.updates.check() } },
                subtitle = when (s) { UpdateState.Latest -> S.updateLatest.t(); UpdateState.Checking -> S.updateChecking.t(); UpdateState.Offline -> S.updateOffline.t(); else -> null },
            )
        }
    }
}

/** Offers a new version when the app opens. Never in the middle of a drive or a check. */
@Composable
fun UpdateOffer(app: App) {
    val state by app.updates.state.collectAsStateWithLifecycle()
    val drive by app.link.drive.collectAsStateWithLifecycle()
    val job by app.link.job.collectAsStateWithLifecycle()
    var hidden by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) { app.updates.check() }
    val go = rememberInstaller(app)
    val r = (state as? UpdateState.Available)?.release ?: return
    if (hidden || drive != null || job != JobState.Idle || !app.updates.shouldOffer(r)) return
    val u = units()
    val notes = r.notes[LocalPrefs.current.lang.tag].orEmpty()
    AlertDialog(
        onDismissRequest = { hidden = true; app.updates.later(r) }, title = { Text(S.updateReady.t(r.versionName)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Txt(S.updateYours.t(APP_VERSION, u.number(r.size / 1e6, 1)), Type.sub, LocalPalette.current.dim)
                notes.forEach { Row(Modifier.padding(top = 10.dp)) { Txt("•", Type.sub); Spacer(Modifier.width(8.dp)); Txt(it, Type.sub) } }
                if (!app.updates.mayInstall()) Txt(S.updateAllow.t(), Type.sub, LocalPalette.current.dim, Modifier.padding(top = 14.dp))
            }
        },
        confirmButton = { TextButton({ hidden = true; go(r) }) { Text(S.updateGo.t()) } },
        dismissButton = { TextButton({ hidden = true; app.updates.later(r) }) { Text(S.later.t()) } },
    )
}

@Composable
fun VehicleEditScreen(app: App, nav: Nav, data: CarData, id: String?) {
    val u = units()
    val old = data.vehicles.firstOrNull { it.id == id }?.value
    var name by rememberSaveable { mutableStateOf(old?.name ?: "Outlander PHEV") }
    var year by rememberSaveable { mutableStateOf((old?.year ?: 2018).toString()) }
    var vin by rememberSaveable { mutableStateOf(old?.vin.orEmpty()) }
    var color by rememberSaveable { mutableStateOf(old?.color?.ifEmpty { null } ?: OUR_COLOR) }
    var ah by rememberSaveable { mutableStateOf(u.number(old?.nominalAh ?: 40.0, 1)) }
    var km by rememberSaveable { mutableStateOf("") }
    val kmBad = km.isNotBlank() && Units.parse(km) == null
    val valid = name.isNotBlank() && year.toIntOrNull() in 2012..2035 && (Units.parse(ah) ?: 0.0) in 10.0..200.0 && !kmBad && (vin.isBlank() || vin.length == 17)
    Form((if (old == null) S.addCar else S.carSection).t(), nav, valid, {
        val v = (old ?: Vehicle(name)).copy(name = name.trim(), year = year.toInt(), vin = vin, nominalAh = Units.parse(ah)!!, color = color)
        app.scope.launch {
            if (id != null) app.garage.save(Kind.VEHICLE, v, id)
            else { val new = app.garage.createVehicle(v.copy(odometerKm = Units.parse(km)?.let { u.toKm(it) }, odometerAt = nowMs())); app.settings.update { it.copy(vehicleId = new) } }
        }
        nav.back()
    }) {
        Group(footer = S.vinShort.t()) {
            Field(S.carName.t(), name, { name = it }); Line(); Field(S.year.t(), year, { year = it.filter(Char::isDigit).take(4) }, whole = true); Line()
            if (old == null) { Field(S.odometerNow.t(u.distanceUnit), km, { km = it }, whole = true, error = if (kmBad) S.numberWrong.t() else null); Line() }
            if (old != null) { Field(S.nominal.t(), ah, { ah = it }, number = true); Line() }
            Field(S.vin.t(), vin, { vin = cleanVin(it) }, capitals = true)
        }
        ColorGroup(color) { color = it }
    }
}

fun cleanVin(s: String) = s.uppercase().filter { it in '0'..'9' || it in 'A'..'Z' }.take(17)

@Composable
fun AdapterScreen(app: App, nav: Nav) {
    val prefs = LocalPrefs.current
    var host by rememberSaveable { mutableStateOf(prefs.host) }
    var port by rememberSaveable { mutableStateOf(prefs.port.toString()) }
    val valid = Regex("""(\d{1,3}\.){3}\d{1,3}""").matches(host) && port.toIntOrNull() in 1..65535
    fun keep() { if (valid) app.settings.update { it.copy(host = host, port = port.toInt()) } }
    Page(S.adapter.t(), { keep(); nav.back() }) {
        Group(footer = S.adapterTestNote.t()) { Steps(S.noAdapterFix.t()) }
        Actions { MainButton(S.adapterTest.t(), enabled = valid) { keep(); withCar(app, nav) { app.link.testAdapter() } } }
        Fold(S.adapterAddress.t()) { Group(footer = S.addressNote.t()) { Field(S.address.t(), host, { host = it.trim() }, number = true, error = if (!valid) S.numberWrong.t() else null); Line(); Field(S.port.t(), port, { port = it.filter(Char::isDigit) }, whole = true) } }
    }
}

@Composable
fun JoinForm(app: App, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var code by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<T?>(null) }
    Group(footer = S.cloudJoinNote.t()) { Field(S.codeField.t(), code, { code = it.uppercase().filter { c -> c.isLetterOrDigit() }.take(8); error = null }, capitals = true, error = error?.t()) }
    Actions {
        MainButton((if (busy) S.syncing else S.connect).t(), enabled = code.length == 8 && !busy) {
            busy = true
            scope.launch {
                try { app.sync.join(code, deviceName()); onDone() }
                catch (e: CloudError) { error = when (e.status) { 403 -> S.badCode; 429 -> S.manyTries; else -> S.offline } }
                catch (e: IOException) { error = S.offline }
                busy = false
            }
        }
    }
}

@Composable
fun JoinScreen(app: App, nav: Nav) = Page(S.cloudJoin.t(), nav::back) { JoinForm(app) { nav.replace(Screen.Cloud) } }

/** What the server knows about the garage; `again` reloads it after a change. */
@Composable
private fun garageInfo(app: App, again: Int): Result<GarageInfo>? = produceState<Result<GarageInfo>?>(null, again) { value = runCatching { app.cloud.garage() } }.value

@Composable
private fun CodeBlock(code: String) {
    Txt(code.chunked(4).joinToString(" "), Type.large.copy(fontFamily = FontFamily.Monospace, letterSpacing = 0.06.em), modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp), align = TextAlign.Center)
}

@Composable
fun CloudScreen(app: App, nav: Nav) {
    val p = LocalPalette.current
    val u = units()
    val scope = rememberCoroutineScope()
    var again by remember { mutableStateOf(0) }
    val info = garageInfo(app, again)
    var invite by rememberSaveable { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<DeviceInfo?>(null) }
    val garage = info?.getOrNull()
    Page(LocalPrefs.current.garageName.ifBlank { S.cloud.t() }, nav::back) {
        val (text, level) = syncText(app)
        Group { Item(text, level = level); Line(); Item(S.syncNow.t(), titleColor = p.accent, chevron = false, onClick = { scope.launch { app.sync.run(); again++ } }) }
        if (failed || info?.isFailure == true && level == Level.OK) Group { Item(S.offline.t(), level = Level.WATCH) }
        Group(S.phones.t(), footer = if (invite != null) S.inviteNote.t() else null) {
            Rows(garage?.devices.orEmpty()) { d ->
                val mine = d.id == garage?.thisDevice
                Item(d.name, subtitle = if (mine) S.thisPhone.t() else S.seenOn.t(u.date(d.lastSeen)), trailing = { if (!mine) BarButton(S.remove.t(), onClick = { ask = d }) })
            }
            if (!garage?.devices.isNullOrEmpty()) Line()
            val code = invite
            if (code != null) CodeBlock(code)
            else Item(S.invite.t(), titleColor = p.accent, chevron = false, onClick = { scope.launch { failed = false; try { invite = app.cloud.code("device").code } catch (e: IOException) { failed = true } } })
        }
        if (garage != null) Actions { MainButton(S.leave.t(), quiet = true, danger = true) { ask = DeviceInfo("", S.thisPhone.of(app.settings.now.lang), 0) } }
    }
    ask?.let { d ->
        Confirm(S.removeAsk.t(d.name), if (d.id.isEmpty()) S.leaveNote.t() else S.syncRemoved.t(), S.remove.t(), onDismiss = { ask = null }) {
            scope.launch { if (d.id.isEmpty()) { app.sync.leave(); nav.home() } else { try { app.cloud.removeDevice(d.id); again++ } catch (e: IOException) { failed = true } } }
        }
    }
}

@Composable
fun AssistantsScreen(app: App, nav: Nav) {
    val u = units()
    val device = rememberDevice()
    val scope = rememberCoroutineScope()
    var again by remember { mutableStateOf(0) }
    val info = garageInfo(app, again)
    var url by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf(false) }
    val garage = info?.getOrNull()
    // Kept on the screen: a browser lets a page copy only right at the tap, not after a request.
    LaunchedEffect(garage) { if (garage != null) url = garage.link?.url }
    fun tell(job: suspend () -> Unit) { scope.launch { failed = false; busy = true; try { job() } catch (e: IOException) { failed = true }; busy = false } }
    Page(S.assistants.t(), nav::back, subtitle = S.assistantsNote.t()) {
        if (info?.isFailure == true || failed) Group { Item(S.offline.t(), level = Level.WATCH) }
        val link = url
        Group(footer = S.linkWho.t()) {
            Txt(S.askStep.t(), modifier = Modifier.padding(16.dp))
            Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (link == null) MainButton(S.linkMake.t(), enabled = info != null && !busy) { tell { url = app.cloud.makeLink().url } }
                else {
                    val message = "${S.linkMessage.t()}\n\n$link"
                    MainButton((if (copied == 1) S.linkCopied else S.linkCopy).t()) { device.copy(message); copied = 1 }
                    if (device.canShare) MainButton(S.linkShare.t(), quiet = true) { device.shareText(message) }
                }
            }
        }
        if (link != null) Fold(S.connectFold.t()) {
            Group(footer = S.connectNote.t()) { Steps(S.connectSteps.t()); Line(); Item((if (copied == 2) S.copied else S.copyAddress).t(), titleColor = LocalPalette.current.accent, chevron = false, onClick = { device.copy(link); copied = 2 }) }
        }
        val list = garage?.assistants.orEmpty()
        if (list.isNotEmpty()) Group { Rows(list) { a -> Item(a.name, subtitle = S.connectedOn.t(u.date(a.connectedAt)), trailing = { BarButton(S.remove.t(), onClick = { tell { app.cloud.removeAssistant(a.id); again++ } }) }) } }
        if (link != null) {
            garage?.link?.usedAt?.let { Txt(S.linkUsed.t(u.dateTime(it)), Type.note, LocalPalette.current.dim, Modifier.padding(horizontal = 32.dp).padding(bottom = 12.dp)) }
            Actions { MainButton(S.linkOff.t(), quiet = true, danger = true) { ask = true } }
        }
    }
    if (ask) Confirm(S.linkOffAsk.t(), S.linkOffNote.t(), S.linkOff.t(), onDismiss = { ask = false }) { tell { app.cloud.dropLink(); url = null; copied = 0; again++ } }
}

@Composable
fun AboutScreen(nav: Nav, color: String) = Page(S.about.t(), nav::back) {
    Row(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp), verticalAlignment = Alignment.CenterVertically) {
        Logo(72.dp); Spacer(Modifier.width(16.dp))
        Column { Txt(S.APP, Type.title); Txt(S.version.t(APP_VERSION), Type.sub, LocalPalette.current.dim) }
    }
    Group { Cartoon(color, Modifier.align(Alignment.CenterHorizontally).padding(vertical = 14.dp)) }
    Fold(S.sources.t()) { Group { Txt(S.sourcesText.t(), Type.sub, modifier = Modifier.padding(16.dp)) } }
}

@Composable
fun Logo(size: androidx.compose.ui.unit.Dp) = Image(logoPainter(), S.APP, Modifier.size(size).clip(androidx.compose.foundation.shape.RoundedCornerShape(size * 0.23f)))
