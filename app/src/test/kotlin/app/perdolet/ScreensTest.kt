package app.perdolet

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import app.perdolet.core.*
import app.perdolet.data.Lang
import app.perdolet.data.Prefs
import app.perdolet.ui.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** Opens every screen with the demo car. Set SHOTS=<folder> to keep the pictures. */
abstract class Screens(private val lang: Lang, private val dark: Boolean) {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    protected val app: App get() = ApplicationProvider.getApplicationContext()

    @Before fun demo() = runBlocking {
        app.settings.update { it.copy(lang = lang) }
        Demo.enter(app)
        app.garage.data.first { it.scans.size == 8 && it.trips.isNotEmpty() && it.advice.isNotEmpty() && it.faults.size == 2 }
        Unit
    }

    protected fun shot(name: String, prefs: Prefs = app.settings.now, content: @androidx.compose.runtime.Composable () -> Unit) {
        current.value = { AppTheme(prefs, dark) { content() } }
        rule.waitForIdle()
        Thread.sleep(150) // the trip is read from the database
        rule.waitForIdle()
        val dir = System.getProperty("shots").orEmpty().ifEmpty { return }
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        v.draw(Canvas(b))
        File(dir).mkdirs()
        Bitmap.createScaledBitmap(b, v.width / 3, v.height / 3, true).let { s -> File(dir, "${lang.tag}-${if (dark) "dark" else "light"}-$name.png").outputStream().use { s.compress(Bitmap.CompressFormat.PNG, 90, it) } }
    }
    private val current = androidx.compose.runtime.mutableStateOf<@androidx.compose.runtime.Composable () -> Unit>({})

    @Test open fun everyScreen() {
        rule.setContent { androidx.compose.runtime.key(current.value) { current.value() } }
        repeat(4) { tab -> shot("tab$tab") { Root(app, {}, startTab = tab) } }
        val screens = listOf(
            Screen.CheckResult("demo:scan0"), Screen.DrivePrep(DriveKind.BATTERY_LOAD), Screen.TripResult("demo:trip"), Screen.Faults,
            Screen.FaultView("demo:washer"), Screen.FaultView("fault:demo:phev:U0141"), Screen.FaultEdit(), Screen.SystemView(CarSystem.HYBRID), Screen.ReadingView("hv_soh"),
            Screen.ServiceItemView("engine_oil"), Screen.ServiceEdit("demo:sr1"), Screen.CustomItem(), Screen.ExpenseEdit("demo:fuel0"), Screen.Odometer,
            Screen.VehicleEdit(), Screen.Adapter, Screen.JoinCloud, Screen.Cloud, Screen.Assistants, Screen.About,
        )
        screens.forEachIndexed { i, s -> shot("s%02d-%s".format(i, s::class.simpleName)) { Root(app, {}, start = listOf(s)) } }
        for ((n, list) in listOf(listOf(1f, 4.9f, 5.1f, 5.8f, 7f, 9.6f), listOf(1f, 2.8f, 4.9f, 9.3f, 11f, 13f), listOf(1.5f, 1.95f, 2.15f, 4.05f, 4.6f, 6f), listOf(2.7f, 4.5f, 7.3f), listOf(3f, 5f, 6.65f)).withIndex())
            shot("cartoon$n") { androidx.compose.foundation.layout.Column { list.chunked(2).forEach { two -> androidx.compose.foundation.layout.Row { two.forEach { Cartoon("", androidx.compose.ui.Modifier.weight(1f), n to it) } } } } }
        for (i in 0..4) shot("on$i", app.settings.now.copy(onboarded = false)) { Onboarding(app, {}, startStep = i) }
    }
}

@RunWith(RobolectricTestRunner::class) @Config(qualifiers = "w393dp-h1900dp-xxhdpi") class RussianLight : Screens(Lang.RU, false)
@RunWith(RobolectricTestRunner::class) class UkrainianDark : Screens(Lang.UK, true)
@RunWith(RobolectricTestRunner::class) @Config(qualifiers = "w360dp-h720dp-xxhdpi", fontScale = 1.3f) class EnglishLargeText : Screens(Lang.EN, false)

/** Presses the buttons a person would press. */
@RunWith(RobolectricTestRunner::class)
class Flows : Screens(Lang.RU, false) {
    private fun tap(text: String) { val n = rule.onAllNodesWithText(text).onFirst(); runCatching { n.performScrollTo() }; n.performClick(); rule.waitForIdle() }
    private fun see(text: String, ms: Long = 20_000) = rule.waitUntil(ms) { rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
    private fun open(tab: Int = 0) = rule.setContent { val p = app.settings.flow.collectAsState().value; AppTheme(p, false) { Root(app, {}, startTab = tab) } }

    @Test fun checkFromTheMainScreen() {
        open()
        tap("Проверить машину")
        see("Состояние 83 из 100"); see("Найденные коды")
        rule.onNodeWithText("Назад").performClick()
        see("Проверить машину")
        org.junit.Assert.assertEquals(9, app.garage.data.value.scans.size)
    }

    @Test fun recordADrive() {
        org.robolectric.Shadows.shadowOf(app).grantPermissions("android.permission.POST_NOTIFICATIONS")
        open(1)
        tap("Обычная поездка"); tap("Начать запись")
        rule.waitUntil(20_000) { app.link.drive.value?.sample != null }
        rule.waitUntil(20_000) { (app.link.drive.value?.sample?.get("speed") ?: 0.0) > 5 }
        shot2("drive")
        rule.onNodeWithText("Завершить").performClick()
        see("Выводы")
        org.junit.Assert.assertEquals(2, app.garage.data.value.trips.size)
    }

    @Test fun wifiOffExplainsWhatToDo() = runBlocking {
        @Suppress("DEPRECATION") app.getSystemService(android.net.wifi.WifiManager::class.java).isWifiEnabled = false
        val id = app.garage.createVehicle(Vehicle("Моя", odometerKm = 1000.0, odometerAt = 1))
        app.settings.update { it.copy(vehicleId = id) }
        open()
        tap("Проверить машину")
        see("Попробовать снова"); shot2("no-adapter")
        rule.onNodeWithText("Закрыть").performScrollTo().performClick()
        see("Проверить машину")
    }

    @Test fun clearCodes() {
        open(1)
        tap("Неисправности"); tap("Сбросить ошибки в машине")
        rule.onNodeWithText("Сбросить").performClick()
        see("Ошибки сброшены")
        rule.onNodeWithText("Готово").performClick()
        see("Неисправности")
    }

    @Test fun firstStart() = runBlocking {
        Demo.leave(app)
        open()
        tap("Продолжить без облака")
        rule.onNodeWithContentDescription("Пробег сейчас, км").performTextInput("150000")
        tap("Дальше"); tap("Моторное масло")
        rule.onNodeWithContentDescription("Месяцев назад").performTextInput("5")
        rule.onNodeWithContentDescription("На пробеге, км").performTextInput("144000")
        tap("Дальше"); tap("Ошибка датчика омывателя"); tap("Начать")
        see("Осталось 9\u00a0000 км или 7 мес."); see("Ошибка датчика омывателя")
    }

    private fun shot2(name: String) {
        val dir = System.getProperty("shots").orEmpty().ifEmpty { return }
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File(dir, "flow-$name.png").outputStream().use { o -> Bitmap.createScaledBitmap(b, v.width / 3, v.height / 3, true).compress(Bitmap.CompressFormat.PNG, 90, o) }
    }
    override fun everyScreen() = Unit
}
