package app.perdolet.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.perdolet.core.CarSystem
import app.perdolet.core.Level

/** The car this app is made for is quartz brown, so that is what an unset colour looks like. */
const val OUR_COLOR = "brown"

/** The colours this model was sold in; tools/car-photo.py paints the picture for each. */
internal class Paint(val id: String, val name: T, val color: Color)
internal val PAINTS = listOf(
    Paint("white", T("Белый", "Білий", "White"), Color(0xFFF7F7F5)),
    Paint("silver", T("Серебристый", "Сріблястий", "Silver"), Color(0xFFBFC3C8)),
    Paint("gray", T("Серый", "Сірий", "Grey"), Color(0xFF6B7078)),
    Paint("black", T("Чёрный с вишнёвым отливом", "Чорний з вишневим відтінком", "Ruby black"), Color(0xFF33212A)),
    Paint("brown", T("Коричневый кварц", "Коричневий кварц", "Quartz brown"), Color(0xFF5F5650)),
    Paint("red", T("Красный", "Червоний", "Red"), Color(0xFFB01420)),
)

/** Where each part sits, as a share of the picture's width and height. */
private class Spot(val system: CarSystem, val x: Float, val y: Float, val icon: ImageVector)
private val SPOTS = listOf(
    Spot(CarSystem.AUX_BATTERY, 0.075f, 0.285f, Ic.battery12), Spot(CarSystem.ELECTRONICS, 0.47f, 0.235f, Ic.chip), Spot(CarSystem.ENGINE, 0.72f, 0.345f, Ic.engine),
    Spot(CarSystem.HYBRID, 0.27f, 0.575f, Ic.battery), Spot(CarSystem.TYRES, 0.095f, 0.665f, Ic.tyre), Spot(CarSystem.MOTORS, 0.40f, 0.715f, Ic.leaf),
)

/** The real car in its own colour. Every part carries a badge: quiet when all is well, solid when it needs attention. */
@Composable
fun CarPicture(color: String, modifier: Modifier = Modifier, levels: Map<CarSystem, Level>? = null, onPart: ((CarSystem) -> Unit)? = null) {
    BoxWithConstraints(modifier.fillMaxWidth().aspectRatio(1277f / 774f)) {
        carPainter(PAINTS.firstOrNull { it.id == color }?.id ?: OUR_COLOR)?.let { Image(it, null, Modifier.fillMaxSize()) }
        if (levels != null) for (s in SPOTS) Badge(s, levels[s.system], Modifier.offset(maxWidth * s.x - 22.dp, maxHeight * s.y - 22.dp), onPart)
    }
}

@Composable
private fun Badge(s: Spot, level: Level?, modifier: Modifier, onPart: ((CarSystem) -> Unit)?) {
    val p = LocalPalette.current
    val said = "${Labels.system(s.system).t()}: ${levelText(level ?: Level.INFO).t()}"
    val loud = level == Level.WATCH || level == Level.BAD
    Box(
        modifier.size(44.dp).clip(CircleShape).then(if (onPart != null) Modifier.clickable(role = Role.Button) { onPart(s.system) } else Modifier).semantics { contentDescription = said },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(if (loud) 34.dp else 28.dp).background(p.card, CircleShape).padding(2.dp).background(if (loud) p.level(level) else p.card, CircleShape).border(1.dp, if (p.dark && !loud) p.unknown else Color.Transparent, CircleShape), contentAlignment = Alignment.Center) {
            Icon(s.icon, null, Modifier.size(if (loud) 20.dp else 18.dp), tint = if (loud) p.onAccent else p.level(level))
        }
    }
}

@Composable
fun ColorGroup(color: String, onPick: (String) -> Unit) {
    val p = LocalPalette.current
    Group(S.bodyColor.t(), footer = S.bodyColorNote.t()) {
        CarPicture(color, Modifier.padding(start = 28.dp, end = 28.dp, top = 14.dp))
        Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            for (c in PAINTS) {
                val name = c.name.t()
                Box(Modifier.size(48.dp).clip(CircleShape).selectable(c.id == color, role = Role.RadioButton) { onPick(c.id) }.semantics { contentDescription = name }, contentAlignment = Alignment.Center) {
                    Box(Modifier.size(42.dp).border(2.dp, if (c.id == color) p.accent else Color.Transparent, CircleShape).padding(5.dp).background(c.color, CircleShape).border(1.dp, p.line, CircleShape))
                }
            }
        }
        Txt(PAINTS.firstOrNull { it.id == color }?.name?.t().orEmpty(), Type.sub, p.dim, Modifier.align(Alignment.CenterHorizontally).padding(top = 2.dp, bottom = 14.dp))
    }
}
