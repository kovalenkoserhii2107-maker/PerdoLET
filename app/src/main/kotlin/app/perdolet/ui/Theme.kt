package app.perdolet.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.perdolet.R
import app.perdolet.core.Level
import app.perdolet.data.Prefs

@Immutable
data class Palette(
    val ground: Color, val card: Color, val ink: Color, val dim: Color, val line: Color, val fill: Color, val accent: Color, val onAccent: Color,
    val ok: Color, val watch: Color, val bad: Color, val series: List<Color>, val body: Color, val glass: Color, val dark: Boolean,
) {
    fun level(l: Level?) = when (l) { Level.OK -> ok; Level.WATCH -> watch; Level.BAD -> bad; else -> unknown }
    val unknown get() = if (dark) Color(0xFF6B7280) else Color(0xFF9AA2AE)
}

private val Light = Palette(
    ground = Color(0xFFEDEFF3), card = Color.White, ink = Color(0xFF12151A), dim = Color(0xFF5B626D), line = Color(0xFFDDE0E6), fill = Color(0xFFE3E6EB),
    accent = Color(0xFF0A66D8), onAccent = Color.White, ok = Color(0xFF1B7F45), watch = Color(0xFFA85F00), bad = Color(0xFFC9301F),
    series = listOf(Color(0xFF0A66D8), Color(0xFFC2410C), Color(0xFF7A3FC4)), body = Color(0xFFD5DAE2), glass = Color(0xFFF5F7FA), dark = false,
)
private val Dark = Palette(
    ground = Color.Black, card = Color(0xFF1A1C20), ink = Color(0xFFF4F5F7), dim = Color(0xFF9BA2AE), line = Color(0xFF2E3238), fill = Color(0xFF2A2D33),
    accent = Color(0xFF4C9BFF), onAccent = Color(0xFF00142E), ok = Color(0xFF35C26E), watch = Color(0xFFF0A030), bad = Color(0xFFFF6B5C),
    series = listOf(Color(0xFF4C9BFF), Color(0xFFE0702F), Color(0xFFA66BE8)), body = Color(0xFF2C3037), glass = Color(0xFF0E1013), dark = true,
)

val LocalPalette = staticCompositionLocalOf { Light }

private val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal), Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold), Font(R.font.inter_bold, FontWeight.Bold),
)

/** Large figures keep their width so they do not jump while they change. */
object Type {
    private fun s(size: Int, line: Int, w: FontWeight, track: Double = 0.0, figures: Boolean = false) = TextStyle(fontFamily = Inter, fontSize = size.sp, lineHeight = line.sp, fontWeight = w, letterSpacing = track.em, fontFeatureSettings = if (figures) "tnum" else null)
    val giant = s(76, 80, FontWeight.SemiBold, -0.045, true)
    val large = s(32, 38, FontWeight.Bold, -0.025)
    val title = s(22, 28, FontWeight.Bold, -0.02)
    val figure = s(28, 32, FontWeight.SemiBold, -0.03, true)
    val head = s(17, 22, FontWeight.SemiBold, -0.012)
    val body = s(17, 23, FontWeight.Normal, -0.012)
    val sub = s(15, 20, FontWeight.Normal, -0.006)
    val note = s(13, 18, FontWeight.Normal)
    val tab = s(11, 14, FontWeight.Medium)
}

@Composable
fun AppTheme(prefs: Prefs, dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val p = if (dark) Dark else Light
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = p.accent, onPrimary = p.onAccent, background = p.ground, surface = p.card, onSurface = p.ink, onBackground = p.ink, onSurfaceVariant = p.dim,
        surfaceContainerHigh = p.card, surfaceContainerHighest = p.fill, surfaceContainer = p.card, outline = p.line, outlineVariant = p.line, error = p.bad,
        secondaryContainer = p.fill, onSecondaryContainer = p.ink, primaryContainer = p.fill, onPrimaryContainer = p.ink,
    )
    val d = Typography()
    CompositionLocalProvider(LocalPalette provides p, LocalLang provides prefs.lang, LocalPrefs provides prefs) {
        MaterialTheme(
            colorScheme = scheme,
            typography = d.copy(bodyLarge = Type.body, bodyMedium = Type.sub, bodySmall = Type.note, labelLarge = Type.sub.copy(fontWeight = FontWeight.SemiBold), titleLarge = Type.title, headlineSmall = Type.title, headlineLarge = Type.title),
            content = content,
        )
    }
}
