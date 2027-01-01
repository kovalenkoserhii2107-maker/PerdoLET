package app.perdolet.ui

import kotlin.math.sin
import kotlin.math.cos
import kotlin.math.PI
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.perdolet.core.CarSystem
import app.perdolet.core.Level

private const val W = 400f
private const val H = 168f

private fun path(d: String) = PathParser().parsePathString(d).toPath()

private val BODY = path(
    "M20,112 C18,98 19,88 24,80 L45,43 C49,35 56,31 66,29.5 C112,22 184,21 216,30 C240,37 259,52 275,66 C311,69 350,75 367,88 C378,97 381,110 379,122 C378,127 374,129 368,129 L348,129 A36,36 0 0 0 276,129 L124,129 A36,36 0 0 0 52,129 L32,129 C24,129 21,122 20,112 Z",
)
private val GLASS = path("M50,68 L66,43 C69,39 73,37.5 79,36.8 C118,32 180,31.5 210,39 C228,44 243,54 255,66 L240,68.5 Z")
private val PILLARS = path("M114,34 L110,68 M180,34 L184,68")
private val ENGINE = path("M285,77 L337,80 C342,80.5 345,83 345,87 L341,91 C330,86 296,85 285,92 C282,94 279,92 279,88 L279,82 C279,79 281,77 285,77 Z")
private val BOLT = path("M203,104 L192,116.5 L199,116.5 L196.5,126 L208,113 L200.5,113 Z")

private val PARTS = mapOf(
    CarSystem.HYBRID to Rect(124f, 92f, 276f, 140f), CarSystem.ENGINE to Rect(276f, 62f, 372f, 100f), CarSystem.ELECTRONICS to Rect(214f, 60f, 275f, 92f),
    CarSystem.AUX_BATTERY to Rect(20f, 72f, 80f, 100f),
)

/** The car seen through its side: every part wears the colour of its latest state. */
@Composable
fun CarDrawing(levels: Map<CarSystem, Level>, modifier: Modifier = Modifier, onPart: ((CarSystem) -> Unit)? = null) {
    val p = LocalPalette.current
    val said = CarSystem.entries.map { "${Labels.system(it).t()}: ${levelText(levels[it] ?: Level.INFO).t()}" }.joinToString(". ")
    val handler = remember(onPart) { onPart }
    Canvas(
        modifier.fillMaxWidth().aspectRatio(W / H).semantics { contentDescription = said }.pointerInput(handler) {
            if (handler != null) detectTapGestures { o ->
                val k = W / size.width
                part(Offset(o.x * k, o.y * k))?.let(handler)
            }
        },
    ) {
        val k = size.width / W
        withTransform({ scale(k, k, Offset.Zero) }) {
            fun c(s: CarSystem) = p.level(levels[s])
            drawOval(Color.Black.copy(alpha = if (p.dark) 0.5f else 0.10f), Offset(40f, 153f), Size(320f, 9f))
            drawPath(BODY, p.body)
            drawPath(GLASS, p.glass)
            drawPath(PILLARS, p.body, style = Stroke(5f))
            // Battery pack in the floor: a slab of modules, as in the real car.
            drawRoundRect(c(CarSystem.HYBRID), Offset(130f, 101f), Size(140f, 28f), CornerRadius(5f))
            for (i in 1..9) if (i != 5) drawLine(p.body.copy(alpha = 0.55f), Offset(130f + 14f * i, 105f), Offset(130f + 14f * i, 125f), 1.2f)
            drawRoundRect(c(CarSystem.HYBRID), Offset(188f, 101f), Size(24f, 28f))
            drawPath(BOLT, if (p.dark) Color.Black else Color.White)
            drawPath(ENGINE, c(CarSystem.ENGINE))
            drawRoundRect(c(CarSystem.ELECTRONICS), Offset(226f, 75f), Size(30f, 13f), CornerRadius(3.5f))
            drawRoundRect(c(CarSystem.AUX_BATTERY), Offset(34f, 83f), Size(27f, 15f), CornerRadius(3f))
            drawRect(c(CarSystem.AUX_BATTERY), Offset(39f, 80.2f), Size(5f, 3f)); drawRect(c(CarSystem.AUX_BATTERY), Offset(51f, 80.2f), Size(5f, 3f))
            for (x in listOf(88f, 312f)) wheel(Offset(x, 129f), c(CarSystem.TYRES), c(CarSystem.MOTORS), p)
        }
    }
}

private fun DrawScope.wheel(at: Offset, tyre: Color, motor: Color, p: Palette) {
    drawCircle(tyre, 24f, at, style = Stroke(9f))
    drawCircle(p.body, 19f, at)
    for (i in 0 until 5) {
        val a = (i * 72.0 - 90) * PI / 180
        drawLine(p.glass, at, at + Offset((17 * cos(a)).toFloat(), (17 * sin(a)).toFloat()), 3.2f, StrokeCap.Round)
    }
    drawCircle(motor, 8.5f, at)
}

private fun part(o: Offset): CarSystem? {
    for (x in listOf(88f, 312f)) {
        val d = (o - Offset(x, 129f)).getDistance()
        if (d < 14f) return CarSystem.MOTORS
        if (d < 34f) return CarSystem.TYRES
    }
    return PARTS.entries.firstOrNull { it.value.contains(o) }?.key
}
