package app.perdolet.ui

import kotlin.math.roundToInt
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import app.perdolet.App
import app.perdolet.core.*
import app.perdolet.data.CarData
import app.perdolet.data.Kind
import app.perdolet.data.Prefs
import kotlinx.coroutines.launch

fun faultLevel(f: Fault) = if (f.status == "resolved") Level.OK else if (f.code != null && Assessment.severity(Dtc(f.code!!, f.ecu ?: "", if (f.status == "watching") "pending" else "active")) == Level.BAD) Level.BAD else Level.WATCH

@Composable
fun faultTitle(f: Fault): String = f.title.ifBlank { null } ?: f.code?.let { Codes.describe(it, f.ecu).title.t() } ?: S.faultsList.t()

@Composable
fun Overview(app: App, nav: Nav, data: CarData) {
    val p = LocalPalette.current
    val u = units()
    val prefs = LocalPrefs.current
    val scope = rememberCoroutineScope()
    val systems = data.systems()
    val levels = systems.mapValues { it.value.first.level }
    val plan = data.plan(nowMs())
    val due = plan.filter { it.status == ServiceStatus.OVERDUE || it.status == ServiceStatus.SOON }
    val worst = (levels.values + data.openFaults.map { faultLevel(it.value) } + due.filter { it.status == ServiceStatus.OVERDUE }.map { Level.WATCH }).maxOrNull()
    val lastFull = data.scans.firstOrNull { it.value.score != null }

    Page(data.vehicle?.value?.name ?: S.APP) {
        if (prefs.demo) DemoBanner(app)
        // The verdict and the car are one piece: the sentence says it, the drawing shows where.
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 22.dp)) {
            val (text, color) = when {
                data.scans.isEmpty() && worst == null -> S.carUnknown to p.dim
                worst == Level.BAD -> S.carBad to p.bad; worst == Level.WATCH -> S.carWatch to p.watch; else -> S.carFine to p.ok
            }
            Txt(text.t(), Type.title, color)
            Txt(
                if (lastFull == null) S.carUnknownHint.t() else "${S.scoreOf.t(lastFull.value.score ?: 0)}. ${S.checkedOn.t(u.date(lastFull.value.startedAt))}",
                Type.sub, p.dim, Modifier.padding(top = 3.dp, bottom = 10.dp),
            )
            CarDrawing(levels, Modifier.padding(vertical = 4.dp)) { nav.push(Screen.SystemView(it)) }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Txt(S.tapPart.t(), Type.note, p.dim, Modifier.weight(1f))
            }
        }
        Actions { MainButton(S.checkCar.t()) { startCheck(app, nav, CheckKind.QUICK) } }

        val advice = data.advice.filter { it.value.status == "new" }
        if (advice.isNotEmpty()) Group(S.adviceTitle.t()) {
            Rows(advice.take(3)) { a ->
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (a.value.priority != "info") { LevelIcon(if (a.value.priority == "urgent") Level.BAD else Level.WATCH, androidx.compose.ui.unit.Dp(20f)); Spacer(Modifier.padding(start = 8.dp)) }
                        Txt(a.value.title, Type.head)
                    }
                    Txt(a.value.body, Type.sub, modifier = Modifier.padding(top = 4.dp))
                    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Txt(listOfNotNull(a.value.source.takeIf { it.isNotBlank() }?.let { S.adviceFrom.t(it) }, u.date(a.value.at)).joinToString(", "), Type.note, p.dim, Modifier.weight(1f))
                        BarButton(S.adviceDone.t(), onClick = { scope.launch { app.garage.save(Kind.ADVICE, a.value.copy(status = "done"), a.id) } })
                    }
                }
            }
        }

        val reasons = systems.values.flatMap { (s, _) -> s.reasons.filter { it.startsWith("reading:") }.map { it.removePrefix("reading:") } }
        if (data.openFaults.isNotEmpty() || reasons.isNotEmpty()) Group(S.attention.t()) {
            val rows = buildList<@Composable () -> Unit> {
                data.openFaults.sortedByDescending { faultLevel(it.value) }.take(4).forEach { f ->
                    add { Item(faultTitle(f.value), subtitle = listOfNotNull(f.value.code, f.value.ecu?.let { Labels.unit(it).t() }).joinToString(", ").ifEmpty { null }, level = faultLevel(f.value), onClick = { nav.push(Screen.FaultView(f.id)) }) }
                }
                reasons.distinct().forEach { id -> data.latest(id)?.let { (r, _) -> add { Item(readingName(id), value = u.reading(id, r.value, r.unit), level = r.level, onClick = { nav.push(Screen.ReadingView(id)) }) } } }
            }
            Rows(rows) { it() }
            if (data.openFaults.size > 4) { Line(); Item(S.showAll.t(), titleColor = p.accent, onClick = { nav.push(Screen.Faults) }) }
        }

        data.latest("hv_soh")?.let { (soh, _) ->
            Group(S.batteryHealth.t()) {
                Column(Modifier.fillMaxWidth().clickable { nav.push(Screen.ReadingView("hv_soh")) }.padding(16.dp)) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Txt("${u.number(soh.value)} %", Type.figure, modifier = Modifier.weight(1f))
                        data.latest("hv_capacity_ah")?.let { (c, _) -> Txt(S.capacityOf.t(u.number(c.value, 1), u.number(data.vehicle?.value?.nominalAh ?: 40.0)), Type.sub, p.dim, Modifier.padding(bottom = 3.dp)) }
                    }
                    Spacer(Modifier.height(10.dp))
                    Progress((soh.value / 100).toFloat(), p.level(soh.level))
                }
                data.latest("cell_spread_mv")?.takeIf { it.first.level < Level.WATCH }?.let { (r, s) -> Line(); Item(readingName("cell_spread_mv"), value = u.reading(r.id, r.value, r.unit), level = r.level, onClick = { nav.push(Screen.CheckResult(s.id)) }) }
            }
        }

        Group(S.nextService.t()) {
            val next = plan.filter { it.status != ServiceStatus.UNKNOWN }.take(3)
            if (next.isEmpty()) Item(S.journalEmpty.t(), onClick = { nav.tab = 2 })
            else Rows(next) { ServiceRow(it, nav) }
        }

        Group {
            Item(S.mileage.t(), value = data.km?.let { u.distance(it) } ?: S.mileageUnknown.t(), subtitle = data.kmAt?.let { u.date(it) }, icon = Ic.gauge, onClick = { nav.push(Screen.Odometer) })
            data.trips.firstOrNull()?.let { t -> Line(); Item(S.lastDrive.t(), value = u.distance(t.value.distanceKm, 1), subtitle = u.date(t.value.startedAt), icon = Ic.road, onClick = { nav.push(Screen.TripResult(t.id)) }) }
        }
    }
}

@Composable
fun DemoBanner(app: App) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 16.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(14.dp)).background(p.fill).padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Txt(S.demoBanner.t(), Type.sub, modifier = Modifier.weight(1f).padding(vertical = 8.dp))
        BarButton(S.demoLeave.t(), onClick = { scope.launch { Demo.leave(app) } })
    }
}

@Composable fun readingName(id: String) = Labels.reading(id).let { if (it.group == CarSystem.TYRES) "${S.tyres.t()}: ${it.name.t().replaceFirstChar(Char::lowercase)}" else it.name.t() }

@Composable
fun ServiceRow(s: ServiceState, nav: Nav) {
    val p = LocalPalette.current
    val color = when (s.status) { ServiceStatus.OVERDUE -> p.bad; ServiceStatus.SOON -> p.watch; ServiceStatus.OK -> p.ok; else -> p.unknown }
    Item(
        Labels.service(s.item.key, s.item.title).t(), subtitle = units().countdown(s), onClick = { nav.push(Screen.ServiceItemView(s.item.key)) },
        level = when (s.status) { ServiceStatus.OVERDUE -> Level.BAD; ServiceStatus.SOON -> Level.WATCH; else -> null },
        below = s.used?.let { { Progress(it.toFloat(), color, Modifier.padding(top = 8.dp)) } },
    )
}

@Composable
fun SystemScreen(nav: Nav, data: CarData, system: CarSystem) {
    val u = units()
    val p = LocalPalette.current
    val state = data.systems()[system]
    Page(Labels.system(system).t(), nav::back) {
        if (state == null) { Group { Empty(S.carUnknownHint.t()) }; return@Page }
        val (s, scan) = state
        Row(Modifier.padding(horizontal = 20.dp).padding(bottom = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            LevelIcon(s.level); Spacer(Modifier.padding(start = 10.dp))
            Column { Txt(levelText(s.level).t(), Type.head, p.level(s.level)); Txt(S.checkedOn.t(u.date(scan.value.startedAt)), Type.note, p.dim) }
        }
        val faults = data.openFaults.filter { f -> f.value.code != null && Assessment.systemOf(Dtc(f.value.code!!, f.value.ecu ?: "", "")) == system }
        if (faults.isNotEmpty()) Group(S.codesFound.t()) { Rows(faults) { f -> Item(faultTitle(f.value), subtitle = f.value.code, level = faultLevel(f.value), onClick = { nav.push(Screen.FaultView(f.id)) }) } }
        val ids = data.scans.flatMap { it.value.readings }.filter { Labels.knows(it.id) && Labels.reading(it.id).group == system }.distinctBy { it.id }.sortedBy { Labels.order(it.id) }
        if (system == CarSystem.HYBRID) data.scans.firstOrNull { it.value.cells.isNotEmpty() }?.let { CellsGroup(it.value) }
        if (ids.isNotEmpty()) Group(S.readings.t(), footer = if (ids.any { !it.verified }) S.unverifiedNote.t() else null) { Rows(ids) { ReadingRow(it, nav) } }
    }
}

@Composable
fun ReadingRow(r: Reading, nav: Nav) = Item(
    Labels.reading(r.id).name.t(), value = units().reading(r.id, r.value, r.unit), level = r.level.takeIf { it != Level.INFO },
    subtitle = if (r.verified) null else S.unverified.t(), onClick = { nav.push(Screen.ReadingView(r.id)) },
)

@Composable
fun CellsGroup(scan: Scan) {
    if (scan.cells.isEmpty()) return
    val gap = ((scan.cells.max() - scan.cells.min()) * 1000).roundToInt()
    Group(S.cellsTitle.t(), footer = "${S.cellsNote.t(gap)}. ${S.cellsNorm.t()}") { CellsChart(scan.cells) }
}

@Composable
fun ReadingScreen(nav: Nav, data: CarData, id: String) {
    val u = units()
    val p = LocalPalette.current
    val text = Labels.reading(id)
    val latest = data.latest(id)
    Page(readingName(id), nav::back) {
        if (latest == null) return@Page
        val (r, scan) = latest
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt(u.reading(id, r.value, r.unit), Type.figure)
                if (r.level != Level.INFO) { Spacer(Modifier.padding(start = 12.dp)); LevelIcon(r.level) }
            }
            Txt(listOfNotNull(S.checkedOn.t(u.date(scan.value.startedAt)), if (r.verified) null else S.unverified.t()).joinToString(", "), Type.sub, p.dim, Modifier.padding(top = 2.dp))
            text.norm?.let { Txt(S.normFor.t(it.t()), Type.sub, p.dim) }
            text.about?.let { Txt(it.t(), Type.body, modifier = Modifier.padding(top = 12.dp)) }
        }
        val h = data.history(id)
        if (h.size > 1) Group(S.history.t()) {
            LineChart(listOf(Series(text.name.t(), h.map { (t, v) -> t.toDouble() to v })), { u.date(it.toLong()) }, { u.reading(id, it, r.unit) }, dots = h.size < 25, tickLabel = { u.number(it, maxOf(text.digits, if (r.unit == "V") 3 else 0)) })
        }
    }
}
