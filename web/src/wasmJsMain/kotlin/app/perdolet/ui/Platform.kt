package app.perdolet.ui

import androidx.compose.ui.unit.dp
import androidx.compose.runtime.mutableStateOf
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.decodeToImageBitmap
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.platform.Font
import app.perdolet.App
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import app.perdolet.text
import app.perdolet.Bridge
import app.perdolet.core.DriveKind
import app.perdolet.data.Lang
import app.perdolet.data.Release
import kotlinx.coroutines.launch
import kotlin.io.encoding.Base64

// The browser's side of app/src/main/.../ui/Platform.kt.

const val readsCar = false

private fun inter(name: String, w: FontWeight) = Font("inter_$name", Base64.decode(Bridge.text("fonts/inter_$name.ttf")), w)
val Inter = FontFamily(inter("regular", FontWeight.Normal), inter("medium", FontWeight.Medium), inter("semibold", FontWeight.SemiBold), inter("bold", FontWeight.Bold))

fun deviceName(): String = Bridge.device()
fun zoneOffsetMs(at: Long): Long = Bridge.zoneOffset(at.toDouble()).toLong()

class LocalFormat private constructor(private val tag: String) {
    fun number(v: Double, digits: Int): String = Bridge.number(tag, v, digits)
    fun date(at: Long): String = Bridge.date(tag, at.toDouble())
    fun day(at: Long): String = Bridge.day(tag, at.toDouble())
    fun time(at: Long): String = Bridge.time(tag, at.toDouble())
    fun month(at: Long): String = Bridge.month(tag, at.toDouble())
    companion object { fun of(lang: Lang) = LocalFormat(when (lang) { Lang.RU -> "ru-UA"; Lang.UK -> "uk-UA"; Lang.EN -> "en-GB" }) }
}

/** The browser's back button and the iPhone's edge swipe do what the back button does on Android. */
private object Back {
    val handlers = ArrayList<() -> Unit>()
    init { Bridge.onBack { handlers.lastOrNull()?.invoke() } }
    fun changed() = Bridge.backWanted(handlers.isNotEmpty())
}
@Composable fun BackHandler(enabled: Boolean = true, onBack: () -> Unit) {
    val current by rememberUpdatedState(onBack)
    DisposableEffect(enabled) {
        val h = { current() }
        if (enabled) { Back.handlers.add(h); Back.changed() }
        onDispose { if (Back.handlers.remove(h)) Back.changed() }
    }
}

private val logo by lazy { BitmapPainter(Base64.decode(Bridge.text("icons/icon-192.png")).decodeToImageBitmap()) }
@Composable fun logoPainter(): Painter = logo

private val carFiles = mutableStateMapOf<String, ByteArray>()
private val cars = HashMap<String, Painter>()
/** Only reads the file: pictures can be unpacked no sooner than Compose has started. */
suspend fun loadCar(color: String) { if (color !in carFiles) runCatching { carFiles[color] = Base64.decode(Bridge.binary("car_$color.webp").text()) } }
/** Null for the moment it takes to read the picture. */
@Composable fun carPainter(color: String): Painter? {
    LaunchedEffect(color) { loadCar(color) }
    return carFiles[color]?.let { file -> cars.getOrPut(color) { BitmapPainter(file.decodeToImageBitmap()) } }
}
@Composable fun calmMotion(): Boolean = remember { Bridge.calm() }
@Composable fun KeepAwake() = DisposableEffect(Unit) { Bridge.awake(true); onDispose { Bridge.awake(false) } }

/** The strip under the Home indicator on iPhone. The top is handled by start.css. */
private val strip = mutableStateOf(0.0).also { s -> Bridge.onInset { s.value = it } }
@Composable fun bottomBar(): WindowInsets = WindowInsets(bottom = strip.value.dp)
@Composable fun safeScreen(): PaddingValues = PaddingValues(bottom = strip.value.dp)

class Device {
    val canShare = Bridge.canShare()
    fun shareText(text: String) = Bridge.shareText(text)
    fun openWifi() = Unit
    fun search(words: String) = Bridge.search(words)
    fun copy(text: String) = Bridge.copy(text)
    fun share(name: String, text: String) = Bridge.share(name, text)
}
@Composable fun rememberDevice() = remember { Device() }
@Composable fun rememberDriveStart(app: App, kind: DriveKind, onStarted: () -> Unit): () -> Unit = { app.link.startDrive(kind); onStarted() }
@Composable fun rememberInstaller(app: App): (Release) -> Unit = { r -> app.scope.launch { app.updates.install(r) } }

class PhotoPicker(val camera: (() -> Unit)?, val gallery: () -> Unit)
@Composable fun rememberPhotoPicker(app: App, onPhoto: (String) -> Unit): PhotoPicker {
    val scope = rememberCoroutineScope()
    val current by rememberUpdatedState(onPhoto)
    fun take(camera: Boolean) { scope.launch { app.photos.add(camera)?.let { current(it) } } }
    return remember { PhotoPicker({ take(true) }, { take(false) }) }
}
