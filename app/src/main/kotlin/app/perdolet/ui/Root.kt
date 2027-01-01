package app.perdolet.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.perdolet.App
import app.perdolet.core.CarSystem
import app.perdolet.core.CheckKind
import app.perdolet.core.DriveKind
import app.perdolet.core.PerdoJson
import app.perdolet.data.Lang
import app.perdolet.data.UpdateState
import kotlinx.serialization.Serializable

@Serializable
sealed interface Screen {
    @Serializable data object Job : Screen
    @Serializable data class CheckResult(val id: String) : Screen
    @Serializable data class DrivePrep(val kind: DriveKind) : Screen
    @Serializable data object Drive : Screen
    @Serializable data class TripResult(val id: String) : Screen
    @Serializable data object Faults : Screen
    @Serializable data class FaultView(val id: String) : Screen
    @Serializable data class FaultEdit(val id: String? = null) : Screen
    @Serializable data class SystemView(val system: CarSystem) : Screen
    @Serializable data class ReadingView(val id: String) : Screen
    @Serializable data class ServiceItemView(val key: String) : Screen
    @Serializable data class ServiceEdit(val id: String? = null, val key: String? = null) : Screen
    @Serializable data class CustomItem(val key: String? = null) : Screen
    @Serializable data class ExpenseEdit(val id: String? = null) : Screen
    @Serializable data object Odometer : Screen
    @Serializable data class VehicleEdit(val id: String? = null) : Screen
    @Serializable data object Adapter : Screen
    @Serializable data object Cloud : Screen
    @Serializable data object JoinCloud : Screen
    @Serializable data object Assistants : Screen
    @Serializable data object About : Screen
}

class Nav(initial: List<Screen>, initialTab: Int) {
    var stack by mutableStateOf(initial); private set
    var tab by mutableStateOf(initialTab)
    fun push(s: Screen) { if (stack.lastOrNull() != s) stack = stack + s }
    fun back() { stack = stack.dropLast(1) }
    /** A finished form or a finished check should not stay behind the page it leads to. */
    fun replace(s: Screen) { stack = stack.dropLast(1) + s }
    fun home() { stack = emptyList() }

    companion object {
        val Saver = Saver<Nav, String>(
            save = { "${it.tab}|" + PerdoJson.encodeToString(kotlinx.serialization.builtins.ListSerializer(Screen.serializer()), it.stack) },
            restore = { s -> Nav(runCatching { PerdoJson.decodeFromString(kotlinx.serialization.builtins.ListSerializer(Screen.serializer()), s.substringAfter('|')) }.getOrDefault(emptyList()), s.substringBefore('|').toInt()) },
        )
    }
}

@Composable
fun Root(app: App, onLanguage: (Lang) -> Unit, start: List<Screen> = emptyList(), startTab: Int = 0) {
    val prefs = LocalPrefs.current
    val p = LocalPalette.current
    Box(Modifier.fillMaxSize().background(p.ground)) {
        if (!prefs.onboarded) Onboarding(app, onLanguage)
        else {
            val nav = rememberSaveable(saver = Nav.Saver) { Nav(start, startTab) }
            val data by app.garage.data.collectAsStateWithLifecycle()
            val drive by app.link.drive.collectAsStateWithLifecycle()
            val lastTrip by app.link.lastTrip.collectAsStateWithLifecycle()
            // A finished drive opens its own result, also when it was stopped from the notification.
            LaunchedEffect(drive == null, lastTrip) {
                if (drive == null && nav.stack.lastOrNull() == Screen.Drive) lastTrip?.let { nav.replace(Screen.TripResult(it)) } ?: nav.replace(Screen.Job)
            }
            val holder = rememberSaveableStateHolder()
            BackHandler(nav.stack.isNotEmpty() && nav.stack.last() != Screen.Job) { nav.back() }
            AnimatedContent(
                nav.stack, Modifier.fillMaxSize(), label = "screens", contentKey = { it.size to it.lastOrNull() },
                transitionSpec = {
                    val t = tween<androidx.compose.ui.unit.IntOffset>(320, easing = androidx.compose.animation.core.FastOutSlowInEasing)
                    when {
                        targetState.size > initialState.size -> (slideInHorizontally(t) { it } togetherWith slideOutHorizontally(t) { -it / 4 }).apply { targetContentZIndex = targetState.size.toFloat() }
                        targetState.size < initialState.size -> (slideInHorizontally(t) { -it / 4 } togetherWith slideOutHorizontally(t) { it }).apply { targetContentZIndex = targetState.size.toFloat() }
                        else -> EnterTransition.None togetherWith ExitTransition.None
                    }
                },
            ) { stack ->
                val screen = stack.lastOrNull()
                holder.SaveableStateProvider("${stack.size}:$screen:${if (screen == null) nav.tab else ""}") {
                    Box(Modifier.fillMaxSize().background(p.ground)) {
                        if (screen == null) Tabs(app, nav, data, drive != null, onLanguage) else ScreenContent(app, nav, data, screen)
                    }
                }
            }
            UpdateOffer(app)
        }
    }
}

@Composable
private fun Tabs(app: App, nav: Nav, data: app.perdolet.data.CarData, driving: Boolean, onLanguage: (Lang) -> Unit) {
    val p = LocalPalette.current
    val update by app.updates.state.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            when (nav.tab) {
                0 -> Overview(app, nav, data)
                1 -> ChecksTab(app, nav, data)
                2 -> ServiceTab(app, nav, data)
                else -> SettingsTab(app, nav, data, onLanguage)
            }
        }
        if (driving) Row(Modifier.fillMaxWidth().background(p.accent).clickable { nav.push(Screen.Drive) }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Txt(S.driveRecording.t(), Type.head, p.onAccent, Modifier.weight(1f)); Icon(Ic.chevron, null, Modifier.size(20.dp), tint = p.onAccent)
        }
        Column(Modifier.fillMaxWidth().background(p.card).padding(WindowInsets.navigationBars.asPaddingValues())) {
            Line(0.dp)
            Row(Modifier.fillMaxWidth().height(60.dp)) {
                listOf(Ic.car to S.tabOverview, Ic.pulse to S.tabChecks, Ic.wrench to S.tabService, Ic.sliders to S.tabSettings).forEachIndexed { i, (icon, name) ->
                    val on = nav.tab == i
                    Column(Modifier.weight(1f).fillMaxSize().selectable(on, role = Role.Tab) { nav.tab = i }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                        Box {
                            Icon(icon, null, Modifier.size(27.dp), tint = if (on) p.accent else p.dim)
                            if (i == 3 && update is UpdateState.Available) Box(Modifier.align(Alignment.TopEnd).size(9.dp).background(p.bad, androidx.compose.foundation.shape.CircleShape))
                        }
                        Spacer(Modifier.height(3.dp))
                        Txt(name.t(), Type.tab, if (on) p.accent else p.dim, lines = 1)
                    }
                }
            }
        }
    }
}

@Composable
private fun ScreenContent(app: App, nav: Nav, data: app.perdolet.data.CarData, s: Screen) = when (s) {
    Screen.Job -> JobScreen(app, nav)
    is Screen.CheckResult -> CheckResultScreen(app, nav, data, s.id)
    is Screen.DrivePrep -> DrivePrepScreen(app, nav, s.kind)
    Screen.Drive -> DriveScreen(app, nav)
    is Screen.TripResult -> TripScreen(app, nav, data, s.id)
    Screen.Faults -> FaultsScreen(app, nav, data)
    is Screen.FaultView -> FaultScreen(app, nav, data, s.id)
    is Screen.FaultEdit -> FaultEditScreen(app, nav, data, s.id)
    is Screen.SystemView -> SystemScreen(nav, data, s.system)
    is Screen.ReadingView -> ReadingScreen(nav, data, s.id)
    is Screen.ServiceItemView -> ServiceItemScreen(app, nav, data, s.key)
    is Screen.ServiceEdit -> ServiceEditScreen(app, nav, data, s.id, s.key)
    is Screen.CustomItem -> CustomItemScreen(app, nav)
    is Screen.ExpenseEdit -> ExpenseEditScreen(app, nav, data, s.id)
    Screen.Odometer -> OdometerScreen(app, nav, data)
    is Screen.VehicleEdit -> VehicleEditScreen(app, nav, data, s.id)
    Screen.Adapter -> AdapterScreen(app, nav)
    Screen.Cloud -> CloudScreen(app, nav)
    Screen.JoinCloud -> JoinScreen(app, nav)
    Screen.Assistants -> AssistantsScreen(app, nav)
    Screen.About -> AboutScreen(nav)
}

/** The adapter is busy while a drive is being recorded, so lead there instead. */
fun withCar(app: App, nav: Nav, job: () -> Unit) { if (app.link.drive.value != null) nav.push(Screen.Drive) else { job(); nav.push(Screen.Job) } }
fun startCheck(app: App, nav: Nav, kind: CheckKind) = withCar(app, nav) { app.link.check(kind) }
