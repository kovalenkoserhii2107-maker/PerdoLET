package app.perdolet.ui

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

/** 80 cells around their own average: a weak cell is the bar that hangs lowest. */
@Composable
fun CellsChart(cells: List<Double>, modifier: Modifier = Modifier) {
    val p = LocalPalette.current
    val u = units()
    val avg = cells.average()
    val lowest = cells.indexOf(cells.min()); val highest = cells.indexOf(cells.max())
    val reach = cells.maxOf { abs(it - avg) }.coerceAtLeast(0.010)
    var picked by remember(cells) { mutableIntStateOf(-1) }
    var table by remember { mutableStateOf(false) }
    val lowLevel = if ((cells.max() - cells.min()) * 1000 > 40) Level.BAD else if ((cells.max() - cells.min()) * 1000 > 20) Level.WATCH else Level.OK
    fun name(i: Int) = i + 1
    val shown = if (picked >= 0) picked else lowest
    val label = if (picked < 0) S.cellWeakest.t() else S.cellN.t(name(shown))
    Column(modifier.padding(16.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp)) {
            Txt(if (picked < 0) "$label: ${S.cellN.t(name(shown)).lowercase()}" else label, Type.sub, modifier = Modifier.weight(1f))
            Txt("${u.number(cells[shown], 3)} ${T("В", "В", "V").t()}, ${if (cells[shown] >= avg) "+" else "−"}${u.number(abs(cells[shown] - avg) * 1000)} ${T("мВ", "мВ", "mV").t()}", Type.sub)
        }
        val said = "${S.cellWeakest.t()}: ${name(lowest)}, ${u.number(cells.min(), 3)}. ${S.cellStrongest.t()}: ${name(highest)}, ${u.number(cells.max(), 3)}"
        Canvas(Modifier.fillMaxWidth().height(150.dp).semantics { contentDescription = said }.scrub(cells, { 0f }) { f -> picked = f?.let { (it * cells.size).toInt().coerceIn(0, cells.lastIndex) } ?: -1 }) {
            val slot = size.width / cells.size
            val bar = (slot - 1.5f.dp.toPx()).coerceAtLeast(slot * 0.55f)
            val mid = size.height / 2
            drawLine(p.unknown, Offset(0f, mid), Offset(size.width, mid), 1.dp.toPx())
            cells.forEachIndexed { i, v ->
                val h = ((v - avg) / reach * (size.height / 2 - 4.dp.toPx())).toFloat()
                val color = if (i == lowest) p.level(lowLevel) else p.series[0].copy(alpha = if (picked == -1 || picked == i) 1f else 0.45f)
                drawRoundRect(color, Offset(i * slot + (slot - bar) / 2, if (h >= 0) mid - h else mid), Size(bar, abs(h).coerceAtLeast(1.5f.dp.toPx())), CornerRadius(bar / 3))
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) { Txt("1", Type.note, p.dim); Txt("${cells.size}", Type.note, p.dim) }
        TableToggle(table) { table = !table }
        if (table) cells.withIndex().chunked(4).forEach { r -> TableRow(r.map { "${name(it.index)}: ${u.number(it.value, 3)}" }) }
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
