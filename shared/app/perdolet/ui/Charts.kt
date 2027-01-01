package app.perdolet.ui

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import app.perdolet.core.Assessment
import app.perdolet.core.CellReport
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import app.perdolet.core.Level
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt

data class Series(val name: String, val points: List<Pair<Double, Double>>)

/** Touch follows the finger sideways and leaves vertical scrolling to the page. */
private fun Modifier.scrub(key: Any?, reserved: () -> Float, onAt: (Float?) -> Unit) = pointerInput(key) {
    awaitEachGesture {
        val down = awaitFirstDown()
        onAt(down.position.x / (size.width - reserved()))
        val drag = awaitHorizontalTouchSlopOrCancellation(down.id) { c, _ -> c.consume(); onAt(c.position.x / (size.width - reserved())) }
        if (drag != null) horizontalDrag(drag.id) { it.consume(); onAt(it.position.x / (size.width - reserved())) }
    }
}

fun niceTicks(min: Double, max: Double, count: Int = 3): List<Double> {
    val span = (max - min).takeIf { it > 1e-9 } ?: (abs(max) * 0.1).coerceAtLeast(1.0)
    val raw = span / count
    val mag = 10.0.pow(floor(log10(raw)))
    val step = mag * listOf(1.0, 2.0, 2.5, 5.0, 10.0).first { it * mag >= raw * 0.999 }
    val from = floor(min / step + 1e-9) * step
    val to = ceil((min + span) / step - 1e-9) * step
    return List(((to - from) / step).roundToInt() + 1) { from + it * step }
}

@Composable
fun LineChart(series: List<Series>, xLabel: (Double) -> String, yLabel: (Double) -> String, modifier: Modifier = Modifier, zero: Boolean = false, height: Int = 170, dots: Boolean = false, tickLabel: (Double) -> String = yLabel) {
    val p = LocalPalette.current
    val all = series.flatMap { it.points }
    if (all.isEmpty()) return
    val x0 = all.minOf { it.first }; val x1 = all.maxOf { it.first }
    val ticks = remember(series) { niceTicks(if (zero) minOf(0.0, all.minOf { it.second }) else all.minOf { it.second }, all.maxOf { it.second }) }
    var at by remember(series) { mutableStateOf<Float?>(null) }
    var table by remember { mutableStateOf(false) }
    var plot by remember { mutableStateOf(0f) }
    val measurer = rememberTextMeasurer()
    val style = Type.note.copy(color = p.dim)
    val longest = series.maxBy { it.points.size }
    val picked = at?.let { f -> val x = x0 + (x1 - x0) * f; longest.points.minBy { abs(it.first - x) }.first }
    val summary = series.joinToString(". ") { s -> s.name + ": " + yLabel(s.points.minOf { it.second }) + " – " + yLabel(s.points.maxOf { it.second }) }

    Column(modifier.padding(16.dp)) {
        // The legend doubles as the readout: names always, values for the touched moment.
        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            series.forEachIndexed { i, s ->
                val v = picked?.let { x -> s.points.minByOrNull { abs(it.first - x) }?.second }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (series.size > 1) { Box(Modifier.size(9.dp).clip(CircleShape).background(p.series[i])); Spacer(Modifier.width(6.dp)) }
                    Txt(listOfNotNull(s.name.takeIf { series.size > 1 }, yLabel(v ?: s.points.last().second).takeIf { v != null || series.size == 1 }).joinToString(" "), Type.sub, lines = 1)
                }
            }
            Spacer(Modifier.weight(1f))
            Txt(xLabel(picked ?: x1), Type.note, p.dim, lines = 1)
        }
        Canvas(Modifier.fillMaxWidth().height(height.dp).semantics { contentDescription = summary }.scrub(series, { plot }) { at = it?.coerceIn(0f, 1f) }) {
            val lo = ticks.first(); val hi = ticks.last()
            val inset = 7.dp.toPx()
            val labels = ticks.map { measurer.measure(tickLabel(it), style) }
            val right = labels.maxOf { it.size.width } + 8.dp.toPx()
            plot = right
            fun px(x: Double) = inset + (if (x1 > x0) ((x - x0) / (x1 - x0)).toFloat() else 0.5f) * (size.width - 2 * inset - right)
            fun py(y: Double) = (size.height - 9.dp.toPx()) - ((y - lo) / (hi - lo)).toFloat() * (size.height - 18.dp.toPx())
            ticks.forEachIndexed { i, t ->
                drawLine(p.line, Offset(0f, py(t)), Offset(size.width - right, py(t)), 1.dp.toPx())
                drawText(labels[i], topLeft = Offset(size.width - labels[i].size.width, py(t) - labels[i].size.height / 2))
            }
            series.forEachIndexed { i, s ->
                val path = Path()
                var last: Double? = null
                val gap = (x1 - x0) / 12
                for ((x, y) in s.points) {
                    // A hole in the data stays a hole.
                    if (last == null || (!dots && x - last!! > gap && s.points.size > 30)) path.moveTo(px(x), py(y)) else path.lineTo(px(x), py(y))
                    last = x
                }
                drawPath(path, p.series[i], style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                if (dots || s.points.size == 1) for ((x, y) in s.points) { drawCircle(p.card, 6.dp.toPx(), Offset(px(x), py(y))); drawCircle(p.series[i], 4.dp.toPx(), Offset(px(x), py(y))) }
            }
            if (picked != null) {
                drawLine(p.dim, Offset(px(picked), 0f), Offset(px(picked), size.height), 1.dp.toPx())
                series.forEachIndexed { i, s -> s.points.minByOrNull { abs(it.first - picked) }?.let { drawCircle(p.card, 7.dp.toPx(), Offset(px(it.first), py(it.second))); drawCircle(p.series[i], 5.dp.toPx(), Offset(px(it.first), py(it.second))) } }
            }
        }
        TableToggle(table) { table = !table }
        if (table) {
            val rows = longest.points.let { pts -> if (pts.size <= 12) pts else List(12) { pts[it * (pts.size - 1) / 11] } }
            TableRow(listOf("") + series.map { it.name }, head = true)
            rows.forEach { (x, _) -> TableRow(listOf(xLabel(x)) + series.map { s -> s.points.minByOrNull { abs(it.first - x) }?.let { yLabel(it.second) } ?: "" }) }
        }
    }
}

@Composable private fun TableToggle(open: Boolean, onClick: () -> Unit) = Row(Modifier.padding(top = 4.dp).offset(x = (-10).dp)) { BarButton((if (open) S.chartHide else S.chartTable).t(), onClick = onClick) }

@Composable private fun TableRow(cells: List<String>, head: Boolean = false) = Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
    cells.forEach { Txt(it, Type.note, if (head) LocalPalette.current.dim else LocalPalette.current.ink, Modifier.weight(1f), lines = 1) }
}

/** The battery as a map: even cells are pale, the ones that stand out are solid. Words first, numbers on a tap. */
@Composable
fun CellsMap(cells: List<Double>) {
    val p = LocalPalette.current
    val u = units()
    val lang = LocalLang.current
    val r = remember(cells) { Assessment.cells(cells) }
    var picked by remember(cells) { mutableIntStateOf(-1) }
    var table by remember { mutableStateOf(false) }
    val low = r.low; val high = r.high
    val title = when { r.level == Level.OK -> S.cellsEven.t(); low.size == 1 -> S.cellsOneLow.t(); low.isNotEmpty() -> S.cellsLow.t(low.size); else -> S.cellsUneven.t() }
    val about = when {
        r.level == Level.OK -> S.cellsEvenNote.t(cells.size)
        low.isNotEmpty() -> (if (low.size == 1) S.cellsOneLowNote else S.cellsLowNote).t(low[0] + 1, -r.offsetsMv[low[0]])
        else -> S.cellsHighNote.t(high[0] + 1, r.offsetsMv[high[0]])
    }
    val advice = when (r.level) { Level.WATCH -> S.cellsWatch.t(); Level.BAD -> S.cellsRepair.t(); else -> null }
    Column(Modifier.padding(16.dp)) {
        Row(Modifier.semantics(mergeDescendants = true) {}) {
            LevelIcon(r.level)
            Column(Modifier.padding(start = 10.dp)) { Txt(title, Type.head, p.level(r.level)); Txt(listOfNotNull(about, advice).joinToString(" "), Type.sub, modifier = Modifier.padding(top = 2.dp)) }
        }
        val measurer = rememberTextMeasurer(cacheSize = cells.size * 2)
        val columns = 10; val rows = (cells.size + columns - 1) / columns
        Canvas(
            Modifier.fillMaxWidth().padding(top = 16.dp).aspectRatio(columns / (rows * 0.92f)).semantics { contentDescription = "$title. $about" }
                .pointerInput(cells) {
                    detectTapGestures { at ->
                        val i = (at.y / (size.height.toFloat() / rows)).toInt().coerceIn(0, rows - 1) * columns + (at.x / (size.width.toFloat() / columns)).toInt().coerceIn(0, columns - 1)
                        picked = if (i == picked || i > cells.lastIndex) -1 else i
                    }
                },
        ) {
            val w = size.width / columns; val h = size.height / rows; val gap = 3.dp.toPx(); val round = CornerRadius(6.dp.toPx())
            cells.indices.forEach { i ->
                val odd = r.levels[i] != Level.OK
                val at = Offset(i % columns * w + gap / 2, i / columns * h + gap / 2); val box = Size(w - gap, h - gap)
                drawRoundRect(if (odd) p.level(r.levels[i]) else p.ok.copy(alpha = if (p.dark) 0.24f else 0.16f), at, box, round)
                // The size follows the tile, not the system text size: every number is also in the table.
                val style = Type.tab.copy(fontSize = minOf(box.height * 0.42f, 14.dp.toPx()).toSp(), lineHeight = TextUnit.Unspecified, fontWeight = if (odd) FontWeight.Bold else FontWeight.Medium, color = if (odd) p.onAccent else p.ink.copy(alpha = 0.72f))
                val text = measurer.measure("${i + 1}", style, softWrap = false)
                drawText(text, topLeft = at + Offset((box.width - text.size.width) / 2, (box.height - text.size.height) / 2))
                if (i == picked) drawRoundRect(p.ink, at - Offset(gap / 2, gap / 2), Size(w, h), CornerRadius(round.x + gap / 2), style = Stroke(2.dp.toPx()))
            }
        }
        val mv = picked.takeIf { it >= 0 }?.let { r.offsetsMv[it] }
        Txt(
            if (mv == null) S.cellsTap.t() else "${S.cellAt.t(picked + 1, u.number(cells[picked], 3))}, ${if (mv == 0) S.cellTypical.t() else S.mvShort.t((if (mv > 0) "+" else "−") + abs(mv))}",
            Type.sub, if (mv == null) p.dim else p.ink, Modifier.fillMaxWidth().padding(top = 10.dp).semantics { liveRegion = LiveRegionMode.Polite },
        )
        Row(Modifier.fillMaxWidth().padding(top = 20.dp)) { Txt(S.cellsGap.t(), Type.sub, modifier = Modifier.weight(1f)); Txt(S.mvShort.of(lang, r.gapMv), Type.head) }
        GapScale(r)
        TableToggle(table) { table = !table }
        if (table) cells.withIndex().chunked(4).forEach { row -> TableRow(row.map { "${it.index + 1}: ${u.number(it.value, 3)}" }) }
    }
}

/** Three equal zones: normal up to 20 mV, keep an eye up to 40, repair above. */
@Composable
private fun GapScale(r: CellReport) {
    val p = LocalPalette.current
    val zones = listOf(Triple(Level.OK, S.zoneOk, S.zoneTo.t(20)), Triple(Level.WATCH, S.zoneWatch, "20–40"), Triple(Level.BAD, S.zoneBad, S.zoneFrom.t(40)))
    Canvas(Modifier.fillMaxWidth().padding(top = 8.dp).height(20.dp)) {
        val gap = 3.dp.toPx(); val w = (size.width - gap * 2) / 3; val bar = 8.dp.toPx(); val y = (size.height - bar) / 2
        zones.forEachIndexed { i, (l, _, _) -> drawRoundRect(p.level(l).copy(alpha = if (l == r.level) 1f else 0.28f), Offset(i * (w + gap), y), Size(w, bar), CornerRadius(bar / 2)) }
        val ring = 10.dp.toPx()
        // Inside its zone, clear of the borders, so 20 and 21 never look the same.
        val zone = zones.indexOfFirst { it.first == r.level }
        val x = zone * (w + gap) + (((r.gapMv - zone * 20) / 20f) * w).coerceIn(ring, w - ring)
        drawCircle(p.card, ring, Offset(x, size.height / 2)); drawCircle(p.ink, 7.dp.toPx(), Offset(x, size.height / 2))
    }
    Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
        zones.forEach { (l, name, range) -> Column(Modifier.weight(1f)) { Txt(name.t(), if (l == r.level) Type.note.copy(fontWeight = FontWeight.SemiBold) else Type.note, if (l == r.level) p.ink else p.dim); Txt(range, Type.note, p.dim) } }
    }
}

@Composable
fun MonthBars(values: List<Pair<String, Double>>, text: (Double) -> String) {
    val p = LocalPalette.current
    val top = values.maxOf { it.second }.takeIf { it > 0 } ?: return
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp).height(130.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) {
        values.forEachIndexed { i, (name, v) ->
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "$name: ${text(v)}" }, horizontalAlignment = Alignment.CenterHorizontally) {
                if (v > 0 && (v == top || i == values.lastIndex)) Txt(text(v), Type.note, p.dim, lines = 1)
                Box(Modifier.padding(top = 4.dp).fillMaxWidth(0.62f).height((84 * v / top).coerceAtLeast(2.0).dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(topStart = 5.dp, topEnd = 5.dp)).background(if (i == values.lastIndex) p.accent else p.accent.copy(alpha = 0.45f)))
                Txt(name, Type.note, p.dim, Modifier.padding(top = 4.dp), lines = 1)
            }
        }
    }
}
