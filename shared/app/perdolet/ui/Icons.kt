package app.perdolet.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** One line weight for every icon, drawn for this app. */
object Ic {
    private fun icon(name: String, vararg paths: String, width: Float = 1.9f) = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        for (p in paths) addPath(addPathNodes(p), stroke = SolidColor(Color.Black), strokeLineWidth = width, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round)
    }.build()

    val car = icon("car", "M3.5,16.5 L3.5,12.5 L5.8,7.4 C6.1,6.6 6.8,6.2 7.6,6.2 L16.4,6.2 C17.2,6.2 17.9,6.6 18.2,7.4 L20.5,12.5 L20.5,16.5 Z", "M4,12.2 L20,12.2", "M5.5,16.5 L5.5,19 M18.5,16.5 L18.5,19", "M7,14.4 L8.2,14.4 M15.8,14.4 L17,14.4")
    val pulse = icon("pulse", "M2.5,12.5 L6.5,12.5 L9.3,5 L14,19.5 L16.8,12.5 L21.5,12.5")
    val wrench = icon("wrench", "M14.7,6.6 C15.6,4.5 17.7,3.2 20,3.6 L17,6.6 L17.5,8.9 L19.8,9.4 L21,6.2 C21.6,8.6 20.4,10.9 18.2,11.8 C16.9,12.3 15.7,12.2 14.6,11.8 L6.6,20 C5.8,20.8 4.5,20.8 3.8,20 C3,19.2 3,18 3.8,17.2 L12.1,9.2 C14,8.4 14.2,7.8 14.7,6.6 Z".replace("C14,8.4 14.2,7.8 14.7,6.6", "L14.7,6.6"))
    val sliders = icon("sliders", "M3.5,7 L9,7 M14,7 L20.5,7", "M3.5,17 L12,17 M17,17 L20.5,17", "M11.5,4.6 A2.4,2.4 0 1 1 11.49,4.6 Z", "M14.5,14.6 A2.4,2.4 0 1 1 14.49,14.6 Z")
    val chevron = icon("chevron", "M9.5,6 L15.5,12 L9.5,18", width = 2.1f)
    val back = icon("back", "M14.5,5 L7.5,12 L14.5,19", width = 2.3f)
    val plus = icon("plus", "M12,5 L12,19 M5,12 L19,12", width = 2.2f)
    val check = icon("check", "M5,12.8 L10,17.5 L19,7", width = 2.3f)
    val warn = icon("warn", "M12,4 L21,19.5 L3,19.5 Z", "M12,10 L12,14", "M12,16.8 L12,16.9")
    val cross = icon("cross", "M6,6 L18,18 M18,6 L6,18", width = 2.2f)
    val stop = icon("stop", "M8.2,3.5 L15.8,3.5 L20.5,8.2 L20.5,15.8 L15.8,20.5 L8.2,20.5 L3.5,15.8 L3.5,8.2 Z", "M12,8 L12,12.8", "M12,16 L12,16.1")
    val unknown = icon("unknown", "M12,3.5 A8.5,8.5 0 1 1 11.99,3.5 Z", "M8.5,12 L15.5,12")
    val battery = icon("battery", "M3,8 L18.5,8 L18.5,16 L3,16 Z", "M21.3,10.8 L21.3,13.2", "M6.2,11 L6.2,13 M9.8,11 L9.8,13")
    val code = icon("code", "M4,4.5 L20,4.5 L20,16.5 L4,16.5 Z", "M8,8.5 L10.5,10.5 L8,12.5 M12.5,12.5 L16,12.5", "M9,20 L15,20")
    val road = icon("road", "M8,4 L4,20 M16,4 L20,20", "M12,4.5 L12,7.5 M12,11 L12,14 M12,17.3 L12,20")
    val leaf = icon("bolt", "M13,3 L5.5,13.5 L11,13.5 L10.5,21 L18.5,10 L12.8,10 Z")
    val engine = icon("engine", "M3.5,10 L3.5,16 M3.5,13 L6.5,13 M6.5,9.5 L9,9.5 L10.5,8 L15,8 L17,10 L17,12 L20.5,12 M20.5,9.8 L20.5,17 M20.5,15.5 L17.5,15.5 L15.5,18 L9.5,18 L6.5,15.5 L6.5,9.5", "M9.8,5 L15.2,5 M12.5,5 L12.5,8")
    val tyre = icon("tyre", "M12,3.5 A8.5,8.5 0 1 1 11.99,3.5 Z", "M12,8.3 A3.7,3.7 0 1 1 11.99,8.3 Z")
    val battery12 = icon("battery12", "M3.5,8.5 L20.5,8.5 L20.5,18.5 L3.5,18.5 Z", "M7,8.5 L7,5.5 M17,8.5 L17,5.5", "M6.7,13.5 L9.7,13.5 M14.3,13.5 L17.3,13.5 M15.8,12 L15.8,15")
    val chip = icon("chip", "M7,7 L17,7 L17,17 L7,17 Z", "M10,7 L10,3.8 M14,7 L14,3.8 M10,20.2 L10,17 M14,20.2 L14,17 M7,10 L3.8,10 M7,14 L3.8,14 M20.2,10 L17,10 M20.2,14 L17,14")
    val gauge = icon("gauge", "M4.5,18 A9,9 0 1 1 19.5,18", "M12,13.5 L16,8.8", "M12,13.5 L12,13.6")
    val heat = icon("heat", "M10,13.6 L10,5.5 A2,2 0 0 1 14,5.5 L14,13.6 A4,4 0 1 1 10,13.6 Z", "M12,10 L12,16")
    val camera = icon("camera", "M3.5,8 L7.5,8 L9,5.5 L15,5.5 L16.5,8 L20.5,8 L20.5,18.5 L3.5,18.5 Z", "M12,9.8 A3.2,3.2 0 1 1 11.99,9.8 Z")
    val bubble = icon("bubble", "M4,5 L20,5 L20,16 L12,16 L7.5,20 L7.5,16 L4,16 Z")
}
