package app.perdolet.ui

import android.content.Intent
import android.provider.Settings as SystemSettings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.perdolet.App
import app.perdolet.core.*
import app.perdolet.data.CarData
import app.perdolet.data.Kind
import app.perdolet.link.DriveService
import app.perdolet.link.JobState
import app.perdolet.link.LinkProblem
import kotlinx.coroutines.launch
import java.io.File

@Composable
fun ChecksTab(app: App, nav: Nav, data: CarData) {
    val u = units()
    var all by rememberSaveable { mutableStateOf(false) }
    Page(S.tabChecks.t()) {
        Group(S.onParking.t(), footer = S.parkingHint.t()) {
            val rows = listOf(Triple(CheckKind.QUICK, Ic.pulse, S.quickNote), Triple(CheckKind.BATTERY, Ic.battery, S.batteryNote), Triple(CheckKind.CODES, Ic.code, S.codesNote), Triple(CheckKind.FULL, Ic.car, S.fullNote))
            Rows(rows, 56.dp) { (k, icon, note) -> Item(Labels.check(k).t(), subtitle = note.t(), icon = icon, onClick = { startCheck(app, nav, k) }) }
        }
        Group(S.onRoad.t(), footer = S.roadHint.t()) {
            val rows = listOf(Triple(DriveKind.FREE, Ic.road, S.driveFreeNote), Triple(DriveKind.EV_RANGE, Ic.leaf, S.driveEvNote), Triple(DriveKind.BATTERY_LOAD, Ic.gauge, S.driveLoadNote), Triple(DriveKind.WARM_UP, Ic.heat, S.driveWarmNote))
            Rows(rows, 56.dp) { (k, icon, note) -> Item(Labels.drive(k).t(), subtitle = note.t(), icon = icon, onClick = { nav.push(Screen.DrivePrep(k)) }) }
        }
        Group {
            Item(S.faultsList.t(), value = data.openFaults.size.toString(), icon = Ic.warn, onClick = { nav.push(Screen.Faults) })
        }
        val history = (data.scans.map { it.value.startedAt to ("s" to it.id) } + data.trips.map { it.value.startedAt to ("t" to it.id) }).sortedByDescending { it.first }
        Group(S.history.t()) {
            if (history.isEmpty()) Empty(S.historyEmpty.t())
            Rows(if (all) history else history.take(6)) { (at, e) ->
                if (e.first == "s") data.scans.firstOrNull { it.id == e.second }?.value?.let { s ->
                    Item(Labels.check(s.kind).t(), subtitle = u.dateTime(at), value = s.score?.toString() ?: s.dtcs.size.takeIf { s.kind == CheckKind.CODES }?.let { if (it == 0) S.noCodes.t() else it.toString() }, level = s.systems.maxOfOrNull { it.level } ?: Level.INFO, onClick = { nav.push(Screen.CheckResult(e.second)) })
                } else data.trips.firstOrNull { it.id == e.second }?.value?.let { t ->
                    Item(Labels.drive(t.kind).t(), subtitle = u.dateTime(at), value = u.distance(t.distanceKm, 1), level = t.findings.maxOfOrNull { it.level } ?: Level.INFO, onClick = { nav.push(Screen.TripResult(e.second)) })
                }
            }
            if (!all && history.size > 6) { Line(); Item(S.showAll.t(), titleColor = LocalPalette.current.accent, onClick = { all = true }, chevron = false) }
        }
    }
}

@Composable
fun KeepAwake() { val v = LocalView.current; DisposableEffect(v) { v.keepScreenOn = true; onDispose { v.keepScreenOn = false } } }

fun problemText(x: LinkProblem) = when (x) {
    LinkProblem.WIFI_OFF -> S.wifiOff to S.wifiOffFix; LinkProblem.NO_ADAPTER -> S.noAdapter to S.noAdapterFix; LinkProblem.NO_REPLY -> S.noReply to S.noReplyFix
    LinkProblem.ASLEEP -> S.asleep to S.asleepFix; LinkProblem.MOVING -> S.moving to S.movingFix; LinkProblem.LOST -> S.lost to S.lostFix
}

/** One screen for everything the app does with the car on the spot: check, adapter test, clearing codes. */
@Composable
fun JobScreen(app: App, nav: Nav) {
    val p = LocalPalette.current
    val state by app.link.job.collectAsStateWithLifecycle()
    val context = LocalContext.current
    KeepAwake()
    fun leave() = app.link.cancel() // the state below then closes the screen
    BackHandler { leave() }
    LaunchedEffect(state) {
        when (val s = state) {
            is JobState.CheckDone -> { nav.replace(Screen.CheckResult(s.scanId)); app.link.reset() }
            JobState.Idle -> if (nav.stack.lastOrNull() == Screen.Job) nav.back()
            else -> Unit
        }
    }
    when (val s = state) {
        is JobState.Failed -> Notice(problemText(s.problem).first.t(), problemText(s.problem).second.t(), Level.WATCH) {
            if (app.link.canRetry) MainButton(S.retry.t()) { app.link.retry() }
            if (s.problem in listOf(LinkProblem.WIFI_OFF, LinkProblem.NO_ADAPTER, LinkProblem.NO_REPLY)) MainButton(S.openWifi.t(), quiet = true) { context.startActivity(Intent(SystemSettings.ACTION_WIFI_SETTINGS)) }
            MainButton(S.close.t(), quiet = true) { leave() }
        }
        is JobState.Cleared -> Notice(if (s.units.isEmpty()) S.clearedNone.t() else S.cleared.t(), if (s.units.isEmpty()) S.movingFix.t() else S.clearedNote.t(s.units.size), if (s.units.isEmpty()) Level.WATCH else Level.OK) { MainButton(S.done.t()) { leave() } }
        is JobState.TestDone -> TestResult(s.result) { leave() }
        else -> Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.weight(1f))
            val progress = (s as? JobState.Checking)?.progress
            CircularProgressIndicator(Modifier.size(56.dp), color = p.accent, trackColor = p.fill, strokeWidth = 5.dp)
            Spacer(Modifier.size(28.dp))
            val title = when (s) { is JobState.Checking -> Labels.step(s.progress.step).t(); is JobState.Testing -> S.adapterTest.t(); JobState.Clearing -> S.clearing.t(); else -> S.connecting.t() }
            Txt(title, Type.title, align = TextAlign.Center, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            Txt(
                when { progress?.step == CheckStep.CODES && progress.detail.isNotEmpty() -> Labels.unit(progress.detail).t(); s == JobState.Connecting -> S.connectingHint.t(); else -> S.keepStill.t() },
                Type.sub, p.dim, Modifier.padding(top = 6.dp), align = TextAlign.Center,
            )
            if (progress != null) Progress(progress.fraction, p.accent, Modifier.padding(top = 26.dp, start = 24.dp, end = 24.dp))
            Spacer(Modifier.weight(1.3f))
            MainButton(S.cancel.t(), quiet = true) { leave() }
        }
    }
}

@Composable
fun Notice(title: String, text: String, level: Level, actions: @Composable () -> Unit) = Page(title) {
    Row(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) { LevelIcon(level, 28.dp); Spacer(Modifier.width(14.dp)); Txt(text) }
    Actions { actions() }
}

@Composable
private fun TestResult(r: AdapterTestResult, onDone: () -> Unit) {
    val u = units()
    val (title, note, level) = when (r.verdict) {
        AdapterVerdict.GOOD -> Triple(S.testGood, S.testGoodNote, Level.OK); AdapterVerdict.SHORT_ONLY -> Triple(S.testShort, S.testShortNote, Level.BAD)
        AdapterVerdict.POOR -> Triple(S.testPoor, S.testPoorNote, Level.WATCH); AdapterVerdict.NO_CAR -> Triple(S.testNoCar, S.asleepFix, Level.WATCH)
    }
    Page(title.t()) {
        Row(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) { LevelIcon(level, 28.dp); Spacer(Modifier.width(14.dp)); Txt(note.t()) }
        Group {
            Item(S.testVersion.t(), value = r.info.version.ifBlank { r.info.name })
            r.volts?.let { Line(); Item(S.testVolts.t(), value = u.reading("aux_voltage", it, "V")) }
            if (r.carAnswers) { Line(); Item(S.testLong.t(), value = S.testOf.t(r.longReplies, r.longTotal)); Line(); Item(S.testSpeed.t(), value = S.ms.t(r.averageMs)) }
        }
        Actions { MainButton(S.done.t(), onClick = onDone) }
    }
}

@Composable
fun CheckResultScreen(app: App, nav: Nav, data: CarData, id: String) {
    val p = LocalPalette.current
    val u = units()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var ask by remember { mutableStateOf(false) }
    val scan = data.scans.firstOrNull { it.id == id }?.value
    Page(scan?.let { Labels.check(it.kind).t() }.orEmpty(), nav::back, subtitle = scan?.let { listOfNotNull(u.dateTime(it.startedAt), it.odometerKm?.let { k -> u.distance(k) }).joinToString(", ") }) {
        if (scan == null) return@Page
        if (scan.kind != CheckKind.CODES && scan.systems.isNotEmpty()) Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 22.dp)) {
            scan.score?.let { Txt(S.scoreOf.t(it), Type.title, p.level(scan.systems.maxOfOrNull { s -> s.level })) ; Spacer(Modifier.padding(top = 8.dp)) }
            CarDrawing(scan.systems.associate { it.system to it.level })
        }
        if (scan.kind != CheckKind.CODES && scan.systems.isNotEmpty()) Group(S.systems.t()) {
            Rows(scan.systems.sortedByDescending { it.level }, 52.dp) { s ->
                val why = s.reasons.map { r -> if (r.startsWith("code:")) r.removePrefix("code:") else Labels.reading(r.removePrefix("reading:")).name.t() }
                Item(Labels.system(s.system).t(), subtitle = why.joinToString(", ").ifEmpty { null }, value = if (why.isEmpty()) levelText(s.level).t() else null, level = s.level)
            }
        }
        if (scan.kind != CheckKind.BATTERY) Group(S.codesFound.t(), footer = S.noCodesNote.t(scan.ecus.count { it.answered })) {
            if (scan.dtcs.isEmpty()) Item(S.noCodes.t(), level = Level.OK)
            Rows(scan.dtcs, 52.dp) { d ->
                val text = Codes.describe(d.code, d.ecu)
                val fault = data.faults.firstOrNull { it.value.code == d.code && it.value.ecu == d.ecu }
                Item(text.title.t(), subtitle = "${d.code}, ${Labels.unit(d.ecu).t().replaceFirstChar(Char::lowercase)}", level = Assessment.severity(d), onClick = fault?.let { { nav.push(Screen.FaultView(it.id)) } })
            }
        }
        CellsGroup(scan)
        val known = scan.readings.filter { Labels.knows(it.id) && it.id !in setOf("code_count", "mil").filter { _ -> scan.kind == CheckKind.CODES } }
        CarSystem.entries.forEach { g ->
            val part = known.filter { Labels.reading(it.id).group == g }.sortedBy { Labels.order(it.id) }
            if (part.isNotEmpty()) Group(Labels.system(g).t(), footer = if (part.any { !it.verified }) S.unverifiedNote.t() else null) { Rows(part) { ReadingRow(it, nav) } }
        }
        if (scan.ecus.isNotEmpty()) Group(S.units.t()) {
            Rows(scan.ecus.sortedByDescending { it.answered }) { e -> Item(Labels.unit(e.id).t(), value = (if (!e.answered) S.unitSilent else if (!e.codesRead) S.unitNoCodes else S.unitOk).t().let { it }, subtitle = e.address) }
        }
        Actions {
            MainButton(S.rawLog.t(), quiet = true) {
                scope.launch {
                    val raw = app.garage.get<ScanRaw>(Kind.SCAN_RAW, "$id:raw")?.value ?: return@launch
                    val f = File(context.cacheDir, "shared").apply { mkdirs() }.resolve("perdolet-log.txt")
                    f.writeText(raw.log.joinToString("\n") { "${it.t} ${it.h} ${it.q} > ${it.r.replace("\r", " | ")}" })
                    val uri = FileProvider.getUriForFile(context, "app.perdolet.files", f)
                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
                }
            }
            MainButton(S.delete.t(), quiet = true, danger = true) { ask = true }
        }
    }
    if (ask) Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = false }) { scope.launch { app.garage.deleteCheck(id) }; nav.back() }
}

@Composable
fun DrivePrepScreen(app: App, nav: Nav, kind: DriveKind) {
    fun go() { app.link.reset(); DriveService.start(app, kind); nav.replace(Screen.Drive) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { go() }
    val (note, steps) = when (kind) {
        DriveKind.FREE -> S.driveFreeNote to S.parkingHint
        DriveKind.EV_RANGE -> S.driveEvNote to T("1. Зарядите батарею до 100 %.\n2. Выключите обогрев и кондиционер: они сокращают пробег и могут запустить двигатель.\n3. Езжайте как обычно, пока не заработает двигатель. Остановите запись перед этим или сразу после.\n4. Чем длиннее поездка, тем точнее результат.", "1. Зарядіть батарею до 100 %.\n2. Вимкніть обігрів і кондиціонер: вони скорочують пробіг і можуть запустити двигун.\n3. Їдьте як зазвичай, доки не запрацює двигун. Зупиніть запис перед цим або одразу після.\n4. Що довша поїздка, то точніший результат.", "1. Charge the battery to 100%.\n2. Turn off heating and A/C: they cut the range and can start the engine.\n3. Drive normally until the engine is about to start, then finish the recording.\n4. The longer the drive, the better the estimate.")
        DriveKind.BATTERY_LOAD -> S.driveLoadNote to T("1. Заряд батареи от 50 до 90 %.\n2. Выберите свободную ровную дорогу и соблюдайте ограничения скорости.\n3. Пять раз разгонитесь с 30 до 70 км/⁠ч, сильно нажимая педаль, и плавно замедлитесь.\n4. Смотрите на дорогу, а не в телефон.", "1. Заряд батареї від 50 до 90 %.\n2. Виберіть вільну рівну дорогу й дотримуйтеся обмежень швидкості.\n3. П’ять разів розженіться з 30 до 70 км/⁠год, сильно натискаючи педаль, і плавно сповільніться.\n4. Дивіться на дорогу, а не в телефон.", "1. Battery charge between 50 and 90%.\n2. Pick an empty level road and keep to the speed limit.\n3. Five times, accelerate hard from 30 to 70 km/⁠h, then slow down gently.\n4. Watch the road, not the phone.")
        DriveKind.WARM_UP -> S.driveWarmNote to T("1. Начните с холодным двигателем, лучше утром.\n2. Включите режим CHARGE, чтобы двигатель работал постоянно.\n3. Поездите 15–20 минут.", "1. Почніть із холодним двигуном, краще вранці.\n2. Увімкніть режим CHARGE, щоб двигун працював постійно.\n3. Поїздіть 15–20 хвилин.", "1. Start with a cold engine, ideally in the morning.\n2. Turn on CHARGE mode so the engine keeps running.\n3. Drive for 15–20 minutes.")
    }
    Page(Labels.drive(kind).t(), nav::back, subtitle = note.t()) {
        Group(footer = S.roadHint.t()) { Txt(steps.t(), modifier = Modifier.padding(16.dp)) }
        Actions { MainButton(S.startDrive.t()) { if (android.os.Build.VERSION.SDK_INT >= 33) ask.launch("android.permission.POST_NOTIFICATIONS") else go() } }
    }
}

@Composable
fun DriveScreen(app: App, nav: Nav) {
    val p = LocalPalette.current
    val u = units()
    val state by app.link.drive.collectAsStateWithLifecycle()
    KeepAwake()
    val s = state?.sample
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Txt(state?.let { Labels.drive(it.kind).t() }.orEmpty(), Type.head)
                val running = (s?.get("rpm") ?: 0.0) > 300
                Txt(if (state?.connected != true) S.waitingAdapter.t() else if (running) S.engineOn.t() else S.engineOff.t(), Type.sub, if (state?.connected != true) p.watch else p.dim)
            }
            BarButton(S.close.t(), onClick = nav::back)
        }
        Spacer(Modifier.weight(0.6f))
        // Read at a glance from the dashboard mount.
        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.semantics(mergeDescendants = true) {}) {
            Txt(u.speed(s?.get("speed") ?: 0.0), Type.giant.copy(fontSize = Type.giant.fontSize * 1.7f, lineHeight = Type.giant.lineHeight * 1.6f), if (s == null) p.unknown else p.ink, lines = 1)
            Txt(u.speedUnit, Type.title, p.dim, Modifier.padding(start = 10.dp, bottom = 26.dp))
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Big(S.charge.t(), s?.get("hv_soc")?.let { "${u.number(it)} %" }, Modifier.weight(1f))
            Big(S.distance.t(), state?.distanceKm?.let { u.distance(it, 1) }, Modifier.weight(1f))
        }
        Spacer(Modifier.weight(0.5f))
        Column(Modifier.fillMaxWidth()) {
            fun lv(id: String, v: Double?) = v?.let { Assessment.level(id, it) }
            val rows = listOf(
                Triple(Labels.reading("coolant").name, s?.get("coolant")?.let { u.reading("coolant", it, "°C") }, lv("coolant", s?.get("coolant"))),
                Triple(Labels.reading("front_motor_coil").name, s?.get("front_motor_coil")?.let { u.reading("front_motor_coil", it, "°C") }, lv("front_motor_coil", s?.get("front_motor_coil"))),
                Triple(Labels.reading("cell_min").name, s?.get("cell_min")?.let { u.reading("cell_min", it, "V") }, lv("cell_min", s?.get("cell_min"))),
                Triple(Labels.reading("hv_max_output_kw").name, s?.get("hv_max_output_kw")?.let { u.reading("hv_max_output_kw", it, "kW") }, null),
            )
            rows.forEach { (n, v, l) ->
                Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    Txt(n.t(), Type.body, p.dim, Modifier.weight(1f))
                    if (l != null && l >= Level.WATCH) { LevelIcon(l); Spacer(Modifier.width(8.dp)) }
                    Txt(v ?: "–", Type.title.copy(fontFeatureSettings = "tnum"))
                }
                Line(0.dp)
            }
        }
        Spacer(Modifier.weight(1f))
        Txt(u.duration((state?.seconds ?: 0.0).toInt()), Type.sub, p.dim, Modifier.fillMaxWidth().padding(bottom = 10.dp), align = TextAlign.Center)
        MainButton(S.finish.t()) { app.link.stopDrive() }
    }
}

@Composable private fun Big(name: String, value: String?, modifier: Modifier) = Column(modifier) { Txt(value ?: "–", Type.large.copy(fontFeatureSettings = "tnum"), lines = 1); Txt(name, Type.sub, LocalPalette.current.dim) }

@Composable
fun TripScreen(app: App, nav: Nav, data: CarData, id: String) {
    val u = units()
    val scope = rememberCoroutineScope()
    var ask by remember { mutableStateOf(false) }
    var chunks by remember(id) { mutableStateOf<List<TripChunk>>(emptyList()) }
    val trip = data.trips.firstOrNull { it.id == id }?.value
    LaunchedEffect(id, trip?.sampleCount) { chunks = app.garage.tripRows(id) }
    val series = remember(chunks) { tripSeries(chunks) }
    Page(trip?.let { Labels.drive(it.kind).t() }.orEmpty(), nav::back, subtitle = trip?.let { u.dateTime(it.startedAt) }) {
        if (trip == null) return@Page
        Group(S.conclusions.t()) {
            Rows(trip.findings, 52.dp) { f ->
                val v = f.value?.let { if (f.key == "range") u.distance(it) else u.number(it, if (f.key == "cell_sag") 2 else 0) }
                Item(if (v != null) Labels.finding(f.key).t(v) else Labels.finding(f.key).t(), level = if (f.level == Level.INFO) null else f.level, icon = if (f.level == Level.INFO) Ic.bubble else null)
            }
        }
        Group {
            Figures(listOfNotNull(
                u.distance(trip.distanceKm, 1) to S.distance.t(), u.duration(trip.movingSeconds) to S.duration.t(),
                trip.evSharePercent?.let { "${u.number(it)} %" to S.evShare.t() },
                trip.batteryKwh?.let { "${u.number(kotlin.math.abs(it), 1)} ${S.kwhField.t()}" to (if (it >= 0) S.batteryUsed else S.batteryGained).t() },
                trip.fuelLiters?.takeIf { it > 0 }?.let { "${u.number(it, 2)} ${T("л", "л", "l").t()}" to S.fuelUsed.t() },
                "${u.speed(trip.avgSpeed)} ${u.speedUnit}" to S.avgSpeed.t(), "${u.speed(trip.maxSpeed)} ${u.speedUnit}" to S.maxSpeed.t(),
                trip.restSpreadMv?.let { "${u.number(it)} ${T("мВ", "мВ", "mV").t()}" to S.lowerAtRest.t() }, trip.maxSpreadMv?.let { "${u.number(it)} ${T("мВ", "мВ", "mV").t()}" to S.spreadLoad.t() },
            ))
        }
        val minutes: (Double) -> String = { "${(it / 60).toInt()}:${"%02d".format((it % 60).toInt())}" }
        @Composable fun chart(title: T, ids: List<Pair<String, T>>, unit: String, zero: Boolean = false) {
            val s = ids.mapNotNull { (k, n) -> series[k]?.takeIf { it.size > 1 }?.let { Series(n.t(), it) } }
            if (s.isNotEmpty()) Group(title.t()) { LineChart(s, minutes, { u.reading(ids[0].first, it, unit) }, zero = zero, tickLabel = { if (unit == "km/h") u.speed(it) else u.number(it, if (unit == "V") 2 else 0) }) }
        }
        chart(S.chartSpeed, listOf("speed" to S.speed), "km/h", zero = true)
        chart(S.chartCharge, listOf("hv_soc" to S.charge), "%")
        chart(S.chartCells, listOf("cell_max" to S.lineMax, "cell_min" to S.lineMin), "V")
        chart(S.chartTemps, listOf("coolant" to S.lineEngine, "front_motor_coil" to S.lineMotor, "front_inverter" to S.lineInverter), "°C")
        Actions { MainButton(S.delete.t(), quiet = true, danger = true) { ask = true } }
    }
    if (ask) Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = false }) { scope.launch { app.garage.deleteTrip(id) }; nav.back() }
}

/** Columns of a recording as points, thinned to what a phone screen can show without losing peaks. */
fun tripSeries(chunks: List<TripChunk>): Map<String, List<Pair<Double, Double>>> {
    val columns = chunks.firstOrNull()?.columns ?: return emptyMap()
    val t = columns.indexOf("t").takeIf { it >= 0 } ?: return emptyMap()
    return columns.withIndex().filter { it.index != t }.associate { (i, name) ->
        val points = chunks.flatMap { c -> c.rows.mapNotNull { r -> val x = r.getOrNull(t); val y = r.getOrNull(i); if (x != null && y != null) x to y else null } }
        val bucket = (points.size + 199) / 200
        name to if (bucket <= 1) points else points.chunked(bucket).flatMap { b -> listOf(b.minBy { it.second }, b.maxBy { it.second }).distinct().sortedBy { it.first } }
    }
}
