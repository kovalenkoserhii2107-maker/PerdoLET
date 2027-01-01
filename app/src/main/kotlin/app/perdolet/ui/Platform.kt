package app.perdolet.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.WindowInsets
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings as SystemSettings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.core.content.FileProvider
import app.perdolet.App
import app.perdolet.BuildConfig
import app.perdolet.R
import app.perdolet.core.DriveKind
import app.perdolet.data.Lang
import app.perdolet.data.Release
import app.perdolet.link.DriveService
import kotlinx.coroutines.launch
import java.io.File
import java.text.DateFormat
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

// Everything the shared screens need from Android. web/ has the same names for the browser.

const val APP_VERSION = BuildConfig.VERSION_NAME
const val readsCar = true

val Inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal), Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold), Font(R.font.inter_bold, FontWeight.Bold),
)

fun deviceName() = "${Build.MANUFACTURER} ${Build.MODEL}".replaceFirstChar(Char::uppercase)
fun zoneOffsetMs(at: Long): Long = TimeZone.getDefault().getOffset(at).toLong()

class LocalFormat private constructor(tag: String) {
    private val locale = Locale.forLanguageTag(tag)
    fun number(v: Double, digits: Int): String = NumberFormat.getNumberInstance(locale).apply { minimumFractionDigits = 0; maximumFractionDigits = digits }.format(v)
    fun date(at: Long): String = DateFormat.getDateInstance(DateFormat.MEDIUM, locale).format(Date(at))
    /** Without the year, for dates nobody would mistake. */
    fun day(at: Long): String = SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(locale, "dMMM"), locale).format(Date(at))
    fun time(at: Long): String = DateFormat.getTimeInstance(DateFormat.SHORT, locale).format(Date(at))
    fun month(at: Long): String = SimpleDateFormat("LLL", locale).format(Date(at))
    companion object { fun of(lang: Lang) = LocalFormat(when (lang) { Lang.RU -> "ru-UA"; Lang.UK -> "uk-UA"; Lang.EN -> "en-GB" }) }
}

@Composable fun BackHandler(enabled: Boolean = true, onBack: () -> Unit) = androidx.activity.compose.BackHandler(enabled, onBack)
@Composable fun logoPainter(): Painter = painterResource(R.drawable.logo)
@Composable fun carPainter(color: String): Painter? = painterResource(
    when (color) { "silver" -> R.drawable.car_silver; "gray" -> R.drawable.car_gray; "black" -> R.drawable.car_black; "brown" -> R.drawable.car_brown; "red" -> R.drawable.car_red; else -> R.drawable.car_white },
)
/** The person asked the phone not to move things on the screen. */
@Composable fun calmMotion(): Boolean { val c = LocalContext.current; return remember(c) { SystemSettings.Global.getFloat(c.contentResolver, SystemSettings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f } }
@Composable fun KeepAwake() { val v = LocalView.current; DisposableEffect(v) { v.keepScreenOn = true; onDispose { v.keepScreenOn = false } } }

/** Room for the system buttons below the tabs. */
@Composable fun bottomBar(): WindowInsets = WindowInsets.navigationBars
@Composable fun safeScreen(): PaddingValues = WindowInsets.safeDrawing.asPaddingValues()

class Device(private val context: Context) {
    fun openWifi() = context.startActivity(Intent(SystemSettings.ACTION_WIFI_SETTINGS))
    fun search(words: String) { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + Uri.encode(words)))) } }
    fun copy(text: String) = context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("PerdoLET", text))
    val canShare = true
    fun shareText(text: String) = context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    fun share(name: String, text: String) {
        val f = File(context.cacheDir, "shared").apply { mkdirs() }.resolve(name)
        f.writeText(text)
        val uri = FileProvider.getUriForFile(context, "app.perdolet.files", f)
        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
    }
}
@Composable fun rememberDevice(): Device { val c = LocalContext.current; return remember(c) { Device(c) } }

/** Recording lives in a service with a notification, so Android asks about notifications first. */
@Composable
fun rememberDriveStart(app: App, kind: DriveKind, onStarted: () -> Unit): () -> Unit {
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { DriveService.start(app, kind); onStarted() }
    return { if (Build.VERSION.SDK_INT >= 33) ask.launch("android.permission.POST_NOTIFICATIONS") else { DriveService.start(app, kind); onStarted() } }
}

class PhotoPicker(val camera: (() -> Unit)?, val gallery: () -> Unit)

@Composable
fun rememberPhotoPicker(app: App, onPhoto: (String) -> Unit): PhotoPicker {
    val scope = rememberCoroutineScope()
    fun take(uri: Uri) { scope.launch { app.photos.add(uri)?.let(onPhoto) } }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { it?.let(::take) }
    val target = remember { runCatching { app.photos.newCameraUri() }.getOrNull() }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> if (ok && target != null) take(target) }
    return PhotoPicker(target?.let { { runCatching { camera.launch(it) } } }, { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) })
}

/** Asks for the one-time permission when it is missing and carries on by itself afterwards. */
@Composable
fun rememberInstaller(app: App): (Release) -> Unit {
    var wanted by remember { mutableStateOf<Release?>(null) }
    val settings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val r = wanted; wanted = null
        if (r != null && app.updates.mayInstall()) app.scope.launch { app.updates.install(r) }
    }
    return { r -> if (app.updates.mayInstall()) app.scope.launch { app.updates.install(r) } else { wanted = r; settings.launch(app.updates.permissionIntent()) } }
}
