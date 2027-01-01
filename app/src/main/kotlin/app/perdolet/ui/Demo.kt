package app.perdolet.ui

import app.perdolet.App
import app.perdolet.core.*
import app.perdolet.data.Garage
import app.perdolet.data.Kind
import app.perdolet.data.Prefs
import kotlin.math.sin

/** A made-up car with a believable past. It stays on this phone and never reaches the cloud. */
object Demo {
    private const val DAY = 86_400_000L

    suspend fun enter(app: App) {
        val s = app.settings
        if (s.now.vehicleId.isNotEmpty() && !s.now.demo) s.setWords("home", setOf(s.now.vehicleId))
        fill(app.garage, s.now.lang)
        s.update { it.copy(vehicleId = Prefs.DEMO, onboarded = true) }
    }

    suspend fun leave(app: App) {
        val home = app.settings.words("home").firstOrNull()
        app.settings.update { it.copy(vehicleId = home ?: "", onboarded = home != null) }
        app.db.records().deleteDemo()
    }

    suspend fun fill(g: Garage, lang: app.perdolet.data.Lang) {
        val id = Prefs.DEMO
        val now = System.currentTimeMillis()
        g.createVehicle(Vehicle("Outlander PHEV", odometerKm = 148_320.0, odometerAt = now - 2 * DAY, isDemo = true), id)
        g.saveAll(Kind.ODOMETER, (1..6).map { "demo:odo$it" to OdometerEntry(now - it * 45 * DAY, 148_320.0 - it * 1750, "manual") }, id)
        fun rec(n: Int, days: Int, km: Double, items: List<String>, cost: Double, place: String? = null) = "demo:sr$n" to ServiceRecord(now - days * DAY, km, items, cost = cost, currency = "UAH", place = place)
        g.saveAll(Kind.SERVICE_RECORD, listOf(
            rec(1, 322, 134_050.0, listOf("engine_oil", "oil_filter"), 2950.0, "СТО"), rec(2, 240, 139_200.0, listOf("cabin_filter"), 480.0), rec(3, 820, 117_400.0, listOf("brake_fluid"), 900.0, "СТО"),
            rec(4, 410, 131_000.0, listOf("air_filter"), 650.0), rec(5, 90, 145_100.0, listOf("brake_pads", "suspension", "tyre_rotation"), 1200.0, "СТО"), rec(6, 700, 121_000.0, listOf("transaxle_front", "transaxle_rear"), 3400.0, "СТО"), rec(7, 1100, 104_000.0, listOf("battery_12v"), 5200.0),
        ), id)
        val costs = listOf(1450.0, 1720.0, 980.0, 1640.0, 1310.0, 1580.0, 1120.0)
        g.saveAll(Kind.EXPENSE, costs.mapIndexed { i, c -> "demo:fuel$i" to Expense(now - (4 + i * 24) * DAY, "fuel", c, liters = c / 58) } + (0..5).map { "demo:chg$it" to Expense(now - (9 + it * 30) * DAY, "charging", 290.0 + it * 13, kwh = 67.0 + it * 3) } + ("demo:ins" to Expense(now - 70 * DAY, "insurance", 3100.0)), id)

        // Past checks come from the same engine as real ones, run on simulated cars of different ages.
        for (i in 7 downTo 0) {
            val at = now - (i * 41L + 2) * DAY
            val sim = CarSimulator(Profile.builtIn).apply { values["hv_capacity_ah"] = 32.4 + i * 0.28 + 0.12 * sin(i * 2.1); values["odometer_raw"] = 148_320.0 - i * 1640; if (i > 0) { codes.clear(); values["tyre_rear_right"] = 2.4 } }
            val elm = Elm327(sim) { at }.also { it.initialize() }
            val r = Diagnostics(elm, Profile.builtIn) { at }.run(if (i % 3 == 0) CheckKind.FULL else CheckKind.QUICK, 40.0, 148_000.0)
            g.saveAll(Kind.SCAN, listOf("demo:scan$i" to r.scan), id)
            g.saveAll(Kind.SCAN_RAW, listOf("demo:scan$i:raw" to ScanRaw("demo:scan$i", r.raw)), id)
            if (i == 0) g.saveAll(Kind.FAULT, app.perdolet.data.Faults.merge(id, emptyList(), r.scan), id)
        }
        g.saveAll(Kind.FAULT, listOf("demo:washer" to Fault(now - 20 * DAY, S.washerFault.of(lang), guide = "washer", firstSeenAt = now - 20 * DAY, manual = true)), id)

        var t = 0L
        val clock = { t }
        val sim = CarSimulator(Profile.builtIn, driving = true, clock = clock)
        val reader = LiveReader(Elm327(sim, clock).also { it.initialize() }, Profile.builtIn, clock)
        val drive = DriveRecorder(DriveKind.FREE, now - DAY)
        repeat(1400) { drive.add(reader.next()); t += 1000 }
        g.saveAll(Kind.TRIP, listOf("demo:trip" to drive.finish(now - DAY + t)), id)
        g.saveAll(Kind.TRIP_CHUNK, drive.chunks("demo:trip").map { "demo:trip:${it.index}" to it }, id)
        g.saveAll(Kind.ADVICE, listOf("demo:advice" to Advice(now - DAY, T("Подкачайте заднее правое колесо", "Підкачайте заднє праве колесо", "Pump up the rear right tyre").of(lang),
            T("Давление 2,1 бар, в остальных колёсах около 2,5. Если через неделю снова упадёт, проверьте колесо на прокол.", "Тиск 2,1 бар, в інших колесах близько 2,5. Якщо за тиждень знову впаде, перевірте колесо на прокол.", "It is at 2.1 bar while the others are around 2.5. If it drops again within a week, look for a puncture.").of(lang), "soon", source = "Claude")), id)
    }
}
