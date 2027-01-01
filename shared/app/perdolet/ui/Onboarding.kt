package app.perdolet.ui

import app.perdolet.core.nowMs
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.perdolet.App
import app.perdolet.core.Fault
import app.perdolet.core.ServiceRecord
import app.perdolet.core.Vehicle
import app.perdolet.data.Garage
import app.perdolet.data.Kind
import app.perdolet.data.Lang
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

private val ASKED = listOf("engine_oil", "cabin_filter", "air_filter", "brake_fluid", "brake_pads", "transaxle_front", "spark_plugs", "battery_12v")

/** Everything after the mileage can be skipped; nothing is asked twice. */
@Composable
fun Onboarding(app: App, onLanguage: (Lang) -> Unit, startStep: Int = 0) {
    val prefs = LocalPrefs.current
    val u = units()
    val scope = rememberCoroutineScope()
    var step by rememberSaveable { mutableIntStateOf(startStep) }
    var name by rememberSaveable { mutableStateOf("Outlander PHEV") }
    var year by rememberSaveable { mutableStateOf("2018") }
    var vin by rememberSaveable { mutableStateOf("") }
    var km by rememberSaveable { mutableStateOf("") }
    var color by rememberSaveable { mutableStateOf(OUR_COLOR) }
    val ago = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    val at = remember { androidx.compose.runtime.mutableStateMapOf<String, String>() }
    var open by rememberSaveable { mutableStateOf(listOf<String>()) }
    var washer by rememberSaveable { mutableStateOf(false) }
    var other by rememberSaveable { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }

    /** The garage may already have a car added from the other phone. */
    suspend fun sharedCar() = app.db.records().observe("vehicle", "").first().firstOrNull()?.id
    /** Fresh news from the cloud, without waiting forever on a bad connection. */
    suspend fun refresh() { val sync = app.scope.async { app.sync.run() }; withTimeoutOrNull(8_000) { sync.await() } }
    suspend fun openGarage() {
        val car = sharedCar()
        if (car != null) app.settings.update { it.copy(vehicleId = car, onboarded = true) } else step = 2
    }
    // Setup was cut short after the code had been accepted: the phone is connected, so the code is not asked again.
    LaunchedEffect(Unit) { if (step == 0 && app.settings.now.joined) { refresh(); if (step == 0 && app.settings.now.joined) openGarage() } }

    fun finish() {
        if (saving) return
        saving = true
        val fine = Units.parse(km)?.let { u.toKm(it) }
        app.scope.launch {
            val now = nowMs()
            if (app.settings.now.joined) refresh()
            val id = sharedCar() ?: app.garage.createVehicle(Vehicle(name.trim().ifEmpty { "Outlander PHEV" }, vin.takeIf { it.length == 17 }.orEmpty(), year = year.toIntOrNull() ?: 2018, odometerKm = fine, odometerAt = now, color = color))
            val records = open.mapNotNull { k ->
                val months = Units.parse(ago[k].orEmpty()); val atKm = Units.parse(at[k].orEmpty())?.let { u.toKm(it) }
                if (months == null && atKm == null) null
                else Garage.newId() to ServiceRecord(now - ((months ?: 0.0) * 30.4375 * 86_400_000).toLong(), atKm, if (k == "engine_oil") listOf(k, "oil_filter") else if (k == "transaxle_front") listOf(k, "transaxle_rear") else listOf(k))
            }
            app.garage.saveAll(Kind.SERVICE_RECORD, records, id)
            val lang = prefs.lang
            val faults = listOfNotNull(if (washer) Fault(now, S.washerFault.of(lang), guide = "washer", firstSeenAt = now, manual = true) else null, other.trim().ifEmpty { null }?.let { Fault(now, it, firstSeenAt = now, manual = true) })
            app.garage.saveAll(Kind.FAULT, faults.map { Garage.newId() to it }, id)
            app.settings.update { it.copy(vehicleId = id, onboarded = true) }
        }
    }

    BackHandler(step > 0) { step = if (step == 1 || step == 2) 0 else step - 1 }
    when (step) {
        0 -> Column(Modifier.fillMaxSize().padding(safeScreen()).padding(24.dp)) {
            Segmented(Lang.entries.map { it to it.label }, prefs.lang, onSelect = onLanguage)
            Spacer(Modifier.weight(1f))
            Logo(112.dp)
            Txt(S.APP, Type.large.copy(fontSize = Type.giant.fontSize * 0.62f, lineHeight = Type.giant.lineHeight * 0.68f), modifier = Modifier.padding(top = 22.dp))
            Txt(S.welcome.t(), Type.title, modifier = Modifier.padding(top = 6.dp))
            Txt((if (prefs.joined) S.joinedNote else S.welcomeNote).t(), Type.body, LocalPalette.current.dim, Modifier.padding(top = 10.dp))
            Spacer(Modifier.weight(1.2f))
            if (prefs.joined) MainButton(S.next.t()) { scope.launch { openGarage() } }
            else {
                MainButton(S.haveCode.t()) { step = 1 }
                Spacer(Modifier.height(10.dp))
                MainButton(S.noCode.t(), quiet = true) { step = 2 }
            }
            Spacer(Modifier.height(10.dp))
            MainButton(S.demoOpen.t(), quiet = true) { scope.launch { Demo.enter(app) } }
        }
        1 -> Page(S.haveCode.t(), { step = 0 }) {
            JoinForm(app) { scope.launch { openGarage() } }
        }
        2 -> Page(S.aboutCar.t(), { step = 0 }, subtitle = S.aboutCarNote.t()) {
            val bad = km.isNotBlank() && Units.parse(km) == null
            Group(footer = S.vinHint.t()) {
                Segmented(listOf(false to S.unitsKm.t(), true to S.unitsMi.t()), prefs.miles, Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)) { m -> app.settings.update { it.copy(miles = m) } }
                Field(S.odometerNow.t(u.distanceUnit), km, { km = it }, whole = true, error = if (bad) S.numberWrong.t() else null); Line()
                Field(S.carName.t(), name, { name = it }); Line(); Field(S.year.t(), year, { year = it.filter(Char::isDigit).take(4) }, whole = true); Line()
                Field(S.vin.t(), vin, { vin = cleanVin(it) }, capitals = true, hint = S.optional.t())
            }
            ColorGroup(color) { color = it }
            Actions { MainButton((if (km.isBlank()) S.skip else S.next).t(), enabled = !bad) { step = 3 } }
        }
        3 -> Page(S.lastServices.t(), { step = 2 }, subtitle = S.lastServicesNote.t()) {
            Group {
                Rows(ASKED, 54.dp) { k ->
                    Column(Modifier.fillMaxWidth()) {
                        CheckItem(Labels.service(k).t(), k in open) { on -> open = if (on) open + k else open - k }
                        if (k in open) Column(Modifier.padding(start = 38.dp, bottom = 6.dp)) {
                            Field(S.monthsAgo.t(), ago[k].orEmpty(), { ago[k] = it }, number = true)
                            Field(S.atMileage.t(u.distanceUnit), at[k].orEmpty(), { at[k] = it }, whole = true, hint = S.optional.t())
                        }
                    }
                }
            }
            Actions { MainButton((if (open.isEmpty()) S.skip else S.next).t()) { step = 4 } }
        }
        else -> Page(S.knownIssues.t(), { step = 3 }, subtitle = S.knownIssuesNote.t()) {
            Group { CheckItem(S.washerFault.t(), washer) { washer = it }; Line(); Field(S.otherIssue.t(), other, { other = it }, hint = S.optional.t()) }
            Actions { MainButton(S.start.t(), enabled = !saving) { finish() } }
        }
    }
}
