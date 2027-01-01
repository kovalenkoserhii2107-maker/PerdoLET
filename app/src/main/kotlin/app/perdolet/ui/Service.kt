package app.perdolet.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import app.perdolet.App
import app.perdolet.core.*
import app.perdolet.data.CarData
import app.perdolet.data.Kind
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneId

/** Money from service records and other expenses in one list. */
private data class Spend(val at: Long, val category: String, val amount: Double, val currency: String, val title: String?, val open: Screen)

@Composable
fun ServiceTab(app: App, nav: Nav, data: CarData) {
    val p = LocalPalette.current
    val u = units()
    var tab by rememberSaveable { mutableStateOf(0) }
    Page(S.tabService.t(), action = { BarIcon(Ic.plus, (if (tab == 2) S.addExpense else S.addService).t()) { nav.push(if (tab == 2) Screen.ExpenseEdit() else Screen.ServiceEdit()) } }) {
        Segmented(listOf(0 to S.plan.t(), 1 to S.journal.t(), 2 to S.expenses.t()), tab, Modifier.padding(horizontal = 16.dp).padding(bottom = 22.dp)) { tab = it }
        when (tab) {
            0 -> {
                val plan = data.plan(System.currentTimeMillis())
                val due = plan.filter { it.status == ServiceStatus.OVERDUE || it.status == ServiceStatus.SOON }
                val fine = plan.filter { it.status == ServiceStatus.OK }
                val unknown = plan.filter { it.status == ServiceStatus.UNKNOWN }
                if (due.isNotEmpty()) Group(S.attention.t()) { Rows(due) { ServiceRow(it, nav) } }
                if (fine.isNotEmpty()) Group(S.levelOk.t()) { Rows(fine) { ServiceRow(it, nav) } }
                if (unknown.isNotEmpty()) Group(S.neverDone.t()) { Rows(unknown) { s -> Item(Labels.service(s.item.key, s.item.title).t(), subtitle = u.every(s.item.intervalKm, s.item.intervalMonths), onClick = { nav.push(Screen.ServiceItemView(s.item.key)) }) } }
                val hidden = data.serviceItems.filter { !it.value.enabled }
                if (hidden.isNotEmpty()) Group(S.hiddenItems.t()) { Rows(hidden) { s -> Item(Labels.service(s.value.key, s.value.title).t(), titleColor = p.dim, onClick = { nav.push(Screen.ServiceItemView(s.value.key)) }) } }
                Actions { MainButton(S.customItem.t(), quiet = true) { nav.push(Screen.CustomItem()) } }
            }
            1 -> Group {
                if (data.services.isEmpty()) Empty(S.journalEmpty.t())
                Rows(data.services) { s ->
                    Item(serviceTitle(s.value, data), subtitle = listOfNotNull(u.date(s.value.at), s.value.km?.let { u.distance(it) }, s.value.place).joinToString(", "), value = s.value.cost?.let { u.money(it, s.value.currency ?: "UAH") }, onClick = { nav.push(Screen.ServiceEdit(s.id)) })
                }
            }
            else -> Expenses(nav, data)
        }
    }
}

@Composable
fun serviceTitle(s: ServiceRecord, data: CarData): String =
    (s.items.map { k -> Labels.service(k, data.serviceItems.firstOrNull { it.value.key == k }?.value?.title).t() } + listOfNotNull(s.title?.takeIf { it.isNotBlank() })).joinToString(", ").ifEmpty { S.otherWork.t() }

@Composable
private fun Expenses(nav: Nav, data: CarData) {
    val u = units()
    val zone = ZoneId.systemDefault()
    val all = (data.services.filter { (it.value.cost ?: 0.0) > 0 }.map { Spend(it.value.at, "service", it.value.cost!!, it.value.currency ?: "UAH", serviceTitle(it.value, data), Screen.ServiceEdit(it.id)) } +
        data.expenses.map { Spend(it.value.at, it.value.category, it.value.amount, it.value.currency, it.value.notes, Screen.ExpenseEdit(it.id)) }).sortedByDescending { it.at }
    if (all.isEmpty()) { Group { Empty(S.expensesEmpty.t()) }; Actions { MainButton(S.addExpense.t()) { nav.push(Screen.ExpenseEdit()) } }; return }
    fun month(at: Long) = YearMonth.from(Instant.ofEpochMilli(at).atZone(zone))
    val now = YearMonth.now(zone)
    // Different currencies never get added together.
    val main = LocalPrefs.current.currency.let { c -> if (all.any { it.currency == c }) c else all.first().currency }
    val year = all.filter { month(it.at) > now.minusMonths(12) }
    Group {
        Figures(listOf(S.thisMonth to all.filter { month(it.at) == now }, S.thisYear to year).map { (n, list) ->
            (list.groupBy { it.currency }.map { (c, l) -> u.money(l.sumOf { it.amount }, c) }.joinToString(" + ").ifEmpty { u.money(0.0, main) }) to n.t()
        })
        MonthBars((5 downTo 0).map { back -> val m = now.minusMonths(back.toLong()); u.month(m.atDay(15).atStartOfDay(zone).toInstant().toEpochMilli()) to all.filter { it.currency == main && month(it.at) == m }.sumOf { it.amount } }) { u.number(it) }
    }
    val parts = year.filter { it.currency == main }.groupBy { it.category }.mapValues { e -> e.value.sumOf { it.amount } }.entries.sortedByDescending { it.value }
    if (parts.size > 1) Group(S.thisYear.t()) { Rows(parts) { (c, v) -> Item(Labels.category(c).t(), value = u.money(v, main), below = { Progress((v / parts.first().value).toFloat(), LocalPalette.current.accent, Modifier.padding(top = 8.dp)) }) } }
    Group(S.history.t()) { Rows(all.take(200)) { s -> Item(Labels.category(s.category).t(), subtitle = listOfNotNull(u.date(s.at), s.title?.takeIf { it.isNotBlank() }).joinToString(", "), value = u.money(s.amount, s.currency), onClick = { nav.push(s.open) }) } }
}

@Composable
fun ServiceItemScreen(app: App, nav: Nav, data: CarData, key: String) {
    val p = LocalPalette.current
    val u = units()
    val scope = rememberCoroutineScope()
    val item = data.serviceItems.firstOrNull { it.value.key == key } ?: return Page("", nav::back) {}
    val i = item.value
    val state = Maintenance.status(listOf(i.copy(enabled = true)), data.services.map { it.value }, data.km, System.currentTimeMillis()).first()
    var km by rememberSaveable { mutableStateOf(i.intervalKm?.let { u.kmText(it.toDouble()) }.orEmpty()) }
    var months by rememberSaveable { mutableStateOf(i.intervalMonths?.toString().orEmpty()) }
    val kmValue = km.ifBlank { null }?.let { Units.parse(it) }
    val monthsValue = months.ifBlank { null }?.toIntOrNull()
    val valid = (km.isBlank() || (kmValue ?: 0.0) >= 1) && (months.isBlank() || (monthsValue ?: 0) >= 1)
    val next = i.copy(intervalKm = kmValue?.let { Math.round(u.toKm(it)).toInt() }, intervalMonths = monthsValue)
    val changed = km != i.intervalKm?.let { u.kmText(it.toDouble()) }.orEmpty() || months != i.intervalMonths?.toString().orEmpty()
    Page(Labels.service(key, i.title).t(), nav::back, action = { if (changed) BarButton(S.save.t(), enabled = valid, strong = true, onClick = { scope.launch { app.garage.save(Kind.SERVICE_ITEM, next, item.id) }; nav.back() }) }) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 22.dp)) {
            Txt(u.countdown(state), Type.head, when (state.status) { ServiceStatus.OVERDUE -> p.bad; ServiceStatus.SOON -> p.watch; ServiceStatus.OK -> p.ok; else -> p.dim })
            state.used?.let { Progress(it.toFloat(), when (state.status) { ServiceStatus.OVERDUE -> p.bad; ServiceStatus.SOON -> p.watch; else -> p.ok }, Modifier.padding(top = 10.dp)) }
            state.last?.let { l -> Txt(S.lastDone.t(listOfNotNull(u.date(l.at), l.km?.let { u.distance(it) }).joinToString(", ")), Type.sub, p.dim, Modifier.padding(top = 10.dp)) }
            Labels.serviceNote(key)?.let { Txt(it.t(), Type.body, modifier = Modifier.padding(top = 12.dp)) }
        }
        Actions { MainButton(S.addService.t()) { nav.push(Screen.ServiceEdit(key = key)) } }
        Group(S.interval.t(), footer = S.intervalNote.t()) {
            Field(S.intervalKm.t(u.distanceUnit), km, { km = it }, whole = true, error = if (km.isNotBlank() && (kmValue ?: 0.0) < 1) S.numberWrong.t() else null); Line()
            Field(S.intervalMonths.t(), months, { months = it }, whole = true, error = if (months.isNotBlank() && (monthsValue ?: 0) < 1) S.numberWrong.t() else null); Line()
            SwitchItem(S.trackItem.t(), i.enabled) { on -> scope.launch { app.garage.save(Kind.SERVICE_ITEM, i.copy(enabled = on), item.id) } }
        }
        val done = data.services.filter { key in it.value.items }
        if (done.isNotEmpty()) Group(S.history.t()) { Rows(done) { s -> Item(u.date(s.value.at), subtitle = s.value.km?.let { u.distance(it) }, value = s.value.cost?.let { u.money(it, s.value.currency ?: "UAH") }, onClick = { nav.push(Screen.ServiceEdit(s.id)) }) } }
        if (i.custom) Actions { MainButton(S.delete.t(), quiet = true, danger = true) { scope.launch { app.garage.delete(item.id) }; nav.back() } }
    }
}

@Composable
fun CustomItemScreen(app: App, nav: Nav) {
    val u = units()
    val scope = rememberCoroutineScope()
    var name by rememberSaveable { mutableStateOf("") }
    var km by rememberSaveable { mutableStateOf("") }
    var months by rememberSaveable { mutableStateOf("") }
    val kmV = Units.parse(km)?.takeIf { it >= 1 }; val mV = months.toIntOrNull()?.takeIf { it >= 1 }
    Form(S.customItem.t(), nav, name.isNotBlank() && (kmV != null || mV != null), {
        val key = "custom_${System.currentTimeMillis()}"
        scope.launch { app.garage.save(Kind.SERVICE_ITEM, ServiceItem(key, name.trim(), kmV?.let { Math.round(u.toKm(it)).toInt() }, mV, custom = true), "item:${app.settings.now.vehicleId}:$key") }
        nav.back()
    }) { Group(footer = S.intervalNote.t()) { Field(S.itemName.t(), name, { name = it }); Line(); Field(S.intervalKm.t(u.distanceUnit), km, { km = it }, whole = true); Line(); Field(S.intervalMonths.t(), months, { months = it }, whole = true) } }
}

@Composable
fun ServiceEditScreen(app: App, nav: Nav, data: CarData, id: String?, key: String?) {
    val u = units()
    val scope = rememberCoroutineScope()
    val prefs = LocalPrefs.current
    val old = data.services.firstOrNull { it.id == id }?.value
    var at by rememberSaveable { mutableLongStateOf(old?.at ?: System.currentTimeMillis()) }
    var km by rememberSaveable { mutableStateOf(if (old != null) u.kmText(old.km) else u.kmText(data.km)) }
    var items by rememberSaveable { mutableStateOf(old?.items ?: listOfNotNull(key)) }
    var title by rememberSaveable { mutableStateOf(old?.title.orEmpty()) }
    var cost by rememberSaveable { mutableStateOf(old?.cost?.let { plain(it) }.orEmpty()) }
    var currency by rememberSaveable { mutableStateOf(old?.currency ?: prefs.currency) }
    var place by rememberSaveable { mutableStateOf(old?.place.orEmpty()) }
    var notes by rememberSaveable { mutableStateOf(old?.notes.orEmpty()) }
    var photos by rememberSaveable { mutableStateOf(old?.photos.orEmpty()) }
    var ask by remember { mutableStateOf(false) }
    val kmBad = km.isNotBlank() && Units.parse(km) == null; val costBad = cost.isNotBlank() && Units.parse(cost) == null
    Form((if (old == null) S.addService else S.edit).t(), nav, (items.isNotEmpty() || title.isNotBlank()) && !kmBad && !costBad, {
        val r = ServiceRecord(at, Units.parse(km)?.let { u.toKm(it) }, items, title.trim().ifEmpty { null }, Units.parse(cost), currency, place.trim().ifEmpty { null }, notes.trim().ifEmpty { null }, photos)
        app.scope.launch {
            if (id == null) app.garage.save(Kind.SERVICE_RECORD, r) else app.garage.save(Kind.SERVICE_RECORD, r, id)
            // Work written down today also tells the current mileage.
            if (old == null && r.km != null && r.km!! > (data.km ?: 0.0) && System.currentTimeMillis() - at < 86_400_000) app.garage.addOdometer(r.km!!, "service", at)
        }
        nav.back()
    }) {
        Group(footer = if (items.isEmpty() && title.isBlank()) S.itemsRequired.t() else null) {
            DateField(S.date.t(), at) { at = it }; Line(); Field("${S.mileage.t()}, ${u.distanceUnit}", km, { km = it }, whole = true, error = if (kmBad) S.numberWrong.t() else null); Line()
            Field(S.otherWork.t(), title, { title = it }, hint = S.optional.t())
        }
        Group(S.whatDone.t()) { Rows(data.serviceItems.map { it.value }.sortedByDescending { it.key in listOfNotNull(key) || it.enabled }, 54.dp) { s -> CheckItem(Labels.service(s.key, s.title).t(), s.key in items) { on -> items = if (on) items + s.key else items - s.key } } }
        Group(S.cost.t()) {
            Field(S.cost.t(), cost, { cost = it }, number = true, hint = S.optional.t(), error = if (costBad) S.amountRequired.t() else null); Line()
            CurrencyRow(currency) { currency = it }; Line(); Field(S.place.t(), place, { place = it }, hint = S.optional.t()); Line(); Field(S.notes.t(), notes, { notes = it }, multiline = true, hint = S.optional.t())
        }
        PhotosGroup(app, photos) { photos = it }
        if (id != null) Actions { MainButton(S.delete.t(), quiet = true, danger = true) { ask = true } }
    }
    if (ask) Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = false }) { scope.launch { app.garage.delete(id!!) }; nav.back() }
}

private fun plain(v: Double) = if (v == Math.floor(v)) v.toLong().toString() else v.toString()

@Composable
fun CurrencyRow(value: String, onChange: (String) -> Unit) = Segmented(Units.SIGNS.map { (k, s) -> k to s }, value, Modifier.padding(horizontal = 16.dp, vertical = 10.dp), onChange)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ExpenseEditScreen(app: App, nav: Nav, data: CarData, id: String?) {
    val p = LocalPalette.current
    val u = units()
    val scope = rememberCoroutineScope()
    val prefs = LocalPrefs.current
    val old = data.expenses.firstOrNull { it.id == id }?.value
    var at by rememberSaveable { mutableLongStateOf(old?.at ?: System.currentTimeMillis()) }
    var category by rememberSaveable { mutableStateOf(old?.category ?: "fuel") }
    var amount by rememberSaveable { mutableStateOf(old?.amount?.let { plain(it) }.orEmpty()) }
    var currency by rememberSaveable { mutableStateOf(old?.currency ?: prefs.currency) }
    var km by rememberSaveable { mutableStateOf(u.kmText(old?.km)) }
    var liters by rememberSaveable { mutableStateOf(old?.liters?.let { plain(it) }.orEmpty()) }
    var kwh by rememberSaveable { mutableStateOf(old?.kwh?.let { plain(it) }.orEmpty()) }
    var notes by rememberSaveable { mutableStateOf(old?.notes.orEmpty()) }
    var photos by rememberSaveable { mutableStateOf(old?.photos.orEmpty()) }
    var ask by remember { mutableStateOf(false) }
    val amountBad = amount.isNotBlank() && Units.parse(amount) == null
    val extraBad = listOf(km, liters, kwh).any { it.isNotBlank() && Units.parse(it) == null }
    Form((if (old == null) S.addExpense else S.edit).t(), nav, Units.parse(amount) != null && !extraBad, {
        val e = Expense(at, category, Units.parse(amount)!!, currency, Units.parse(km)?.let { u.toKm(it) }, Units.parse(liters).takeIf { category == "fuel" }, Units.parse(kwh).takeIf { category == "charging" }, notes.trim().ifEmpty { null }, photos)
        app.scope.launch {
            if (id == null) app.garage.save(Kind.EXPENSE, e) else app.garage.save(Kind.EXPENSE, e, id)
            if (old == null && e.km != null && e.km!! > (data.km ?: 0.0) && System.currentTimeMillis() - at < 86_400_000) app.garage.addOdometer(e.km!!, "expense", at)
        }
        nav.back()
    }) {
        FlowRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 22.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Labels.categories.filterKeys { it != "service" }.forEach { (k, n) ->
                val on = k == category
                Box(Modifier.clip(RoundedCornerShape(12.dp)).background(if (on) p.accent else p.card).selectable(on, role = Role.RadioButton) { category = k }.heightIn(min = 44.dp).padding(horizontal = 14.dp, vertical = 11.dp)) { Txt(n.t(), Type.sub, if (on) p.onAccent else p.ink) }
            }
        }
        Group {
            Field(S.amount.t(), amount, { amount = it }, number = true, error = if (amountBad) S.amountRequired.t() else null); Line(); CurrencyRow(currency) { currency = it }; Line()
            DateField(S.date.t(), at) { at = it }
            if (category == "fuel") { Line(); Field(S.liters.t(), liters, { liters = it }, number = true, hint = S.optional.t()) }
            if (category == "charging") { Line(); Field(S.kwhField.t(), kwh, { kwh = it }, number = true, hint = S.optional.t()) }
            Line(); Field("${S.mileage.t()}, ${u.distanceUnit}", km, { km = it }, whole = true, hint = S.optional.t()); Line(); Field(S.notes.t(), notes, { notes = it }, multiline = true, hint = S.optional.t())
        }
        PhotosGroup(app, photos) { photos = it }
        if (id != null) Actions { MainButton(S.delete.t(), quiet = true, danger = true) { ask = true } }
    }
    if (ask) Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = false }) { scope.launch { app.garage.delete(id!!) }; nav.back() }
}

@Composable
private fun PhotosGroup(app: App, ids: List<String>, onChange: (List<String>) -> Unit) {
    val scope = rememberCoroutineScope()
    var open by remember { mutableStateOf<String?>(null) }
    val current by androidx.compose.runtime.rememberUpdatedState(ids)
    fun take(uri: android.net.Uri) { scope.launch { app.photos.add(uri)?.let { onChange(current + it) } } }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { it?.let(::take) }
    val cameraUri = remember { runCatching { app.photos.newCameraUri() }.getOrNull() }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> if (ok && cameraUri != null) take(cameraUri) }
    Group(S.photos.t()) {
        if (ids.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) { ids.forEach { id -> Photo(app, id, Modifier.size(92.dp).clip(RoundedCornerShape(12.dp)).clickable { open = id }, ContentScale.Crop) } }
        Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (cameraUri != null) BarButton(S.takePhoto.t(), onClick = { runCatching { camera.launch(cameraUri) } })
            BarButton(S.pickPhoto.t(), onClick = { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) })
        }
    }
    open?.let { id ->
        Dialog({ open = null }) { Column { Photo(app, id, Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)), ContentScale.FillWidth); Row { BarButton(S.close.t(), onClick = { open = null }); BarButton(S.delete.t(), onClick = { open = null; onChange(ids - id) }) } } }
    }
}

@Composable
private fun Photo(app: App, id: String, modifier: Modifier, scale: ContentScale) {
    val bitmap by produceState<android.graphics.Bitmap?>(null, id) { value = app.photos.load(id, app.cloud) }
    val b = bitmap
    if (b != null) Image(b.asImageBitmap(), S.photoOne.t(), modifier, contentScale = scale) else Box(modifier.background(LocalPalette.current.fill))
}

@Composable
fun OdometerScreen(app: App, nav: Nav, data: CarData) {
    val u = units()
    val scope = rememberCoroutineScope()
    var km by rememberSaveable { mutableStateOf("") }
    val v = Units.parse(km)
    var ask by remember { mutableStateOf<String?>(null) }
    ask?.let { id -> Confirm(S.deleteAsk.t(), S.deleteNote.t(), S.delete.t(), onDismiss = { ask = null }) { scope.launch { app.garage.delete(id) } } }
    Form(S.mileage.t(), nav, v != null && v > 0, { app.scope.launch { app.garage.addOdometer(u.toKm(v!!), "manual") }; nav.back() }) {
        Group { Field(S.odometerNow.t(u.distanceUnit), km, { km = it }, whole = true, hint = u.kmText(data.km), error = if (km.isNotBlank() && v == null) S.numberWrong.t() else null) }
        if (data.odometer.size > 1) Group(S.history.t()) { LineChart(listOf(Series(S.mileage.t(), data.odometer.map { it.value.at.toDouble() to it.value.km }.reversed())), { u.date(it.toLong()) }, { u.distance(it) }, dots = data.odometer.size < 25, tickLabel = { u.number(u.fromKm(it)) }) }
        Group { Rows(data.odometer.take(20)) { o -> Item(u.distance(o.value.km), value = u.date(o.value.at), onClick = null, trailing = { BarIcon(Ic.cross, S.delete.t()) { ask = o.id } }) } }
    }
}
