package app.perdolet.core

import kotlin.math.abs

/** One pass over the values that matter on the move. Missing ones stay out of the map. */
data class Sample(val seconds: Double, val values: Map<String, Double>) {
    operator fun get(id: String) = values[id]
}

/** Polls the car while driving: speed and battery every pass, slow values in turn. */
class LiveReader(private val elm: Elm327, private val profile: Profile, private val clock: () -> Long = System::currentTimeMillis) {
    private val started = clock()
    private val slow = listOf("coolant", "front", "front_cool", "rear_cool", "fuel", "gear", "ecu_v")
    private var turn = 0
    private val held = HashMap<String, Double>()

    suspend fun next(): Sample {
        val now = HashMap<String, Double>()
        for (c in listOf("speed", "rpm")) read(c, now)
        val answered = now.isNotEmpty()
        if ((now["rpm"] ?: 0.0) > 0) read("maf", now)
        read("battery", now)
        val fresh = HashMap<String, Double>()
        read(slow[turn++ % slow.size], fresh)
        held += fresh
        if (!answered && now.isEmpty() && fresh.isEmpty()) throw CarAsleep()
        return Sample((clock() - started) / 1000.0, held + now)
    }

    private suspend fun read(id: String, into: MutableMap<String, Double>) {
        val c = profile.commands.firstOrNull { it.id == id } ?: return
        val ecu = profile.ecu(c.ecu)
        val r = elm.request(ecu.tx, ecu.rx, c.request, 1500) as? ObdReply.Data ?: return
        for (s in c.signals) for ((k, v) in s.decode(r.bytes, c.echo)) into[k] = v
    }
}

class DriveRecorder(private val kind: DriveKind, private val startedAt: Long) {
    private val rows = ArrayList<List<Double?>>()
    private var last: Sample? = null
    var distanceKm = 0.0; private set
    private var evKm = 0.0
    private var moving = 0.0
    private var fuel = 0.0
    private var engineRan = false
    private var first: Sample? = null
    private val max = HashMap<String, Double>()
    private var minCell: Double? = null
    private var maxSpread: Double? = null
    private var warmAt: Double? = null
    private val volts = ArrayList<Double>()

    val seconds get() = last?.seconds ?: 0.0
    val sampleCount get() = rows.size

    fun add(s: Sample) {
        if (first == null && s["hv_soc"] != null) first = s
        val p = last
        if (p != null) {
            val dt = s.seconds - p.seconds
            val a = p["speed"]; val b = s["speed"]
            // A long gap means lost contact. Filling it in would invent distance.
            if (dt in 0.0..6.0 && a != null && b != null) {
                val km = (a + b) / 2 * dt / 3600
                distanceKm += km
                if ((s["rpm"] ?: 0.0) < 300) evKm += km
                if (b > 1) moving += dt
                if ((s["rpm"] ?: 0.0) > 300) fuel += (s["maf"] ?: 0.0) * dt / (14.7 * 745)
            }
        }
        if ((s["rpm"] ?: 0.0) > 300) engineRan = true
        for (k in listOf("speed", "coolant", "front_motor_coil", "front_inverter")) s[k]?.let { max[k] = maxOf(max[k] ?: it, it) }
        s["cell_min"]?.let { minCell = minOf(minCell ?: it, it) }
        spread(s)?.let { maxSpread = maxOf(maxSpread ?: it, it) }
        s["hv_voltage"]?.let { volts += it }
        if (warmAt == null && (s["coolant"] ?: 0.0) >= 75) warmAt = s.seconds
        rows += COLUMNS.map { c -> if (c == "t") Diagnostics.round(s.seconds) else s[c]?.let(Diagnostics::round) }
        last = s
    }

    fun finish(now: Long): Trip {
        val a = first
        val b = last
        val usedAh = if (a?.get("hv_remaining_ah") != null && b?.get("hv_remaining_ah") != null) a["hv_remaining_ah"]!! - b["hv_remaining_ah"]!! else null
        val kwh = usedAh?.takeIf { volts.isNotEmpty() }?.let { it * volts.average() / 1000 }
        val evShare = if (distanceKm > 0.2) evKm / distanceKm * 100 else null
        val capacity = b?.get("hv_capacity_ah")
        // About 70% of the capacity is used before the petrol engine has to start.
        val range = if (kind == DriveKind.EV_RANGE && !engineRan && usedAh != null && usedAh >= 1 && capacity != null) distanceKm / usedAh * capacity * 0.7 else null
        val trip = Trip(
            startedAt = startedAt, finishedAt = now, kind = kind, distanceKm = Diagnostics.round(distanceKm), movingSeconds = moving.toInt(),
            avgSpeed = if (moving > 0) Diagnostics.round(distanceKm / (moving / 3600)) else 0.0, maxSpeed = max["speed"] ?: 0.0,
            evSharePercent = evShare?.let(Diagnostics::round), socStart = a?.get("hv_soc"), socEnd = b?.get("hv_soc"),
            batteryKwh = kwh?.let(Diagnostics::round), evRangeKm = range?.let(Diagnostics::round),
            fuelLiters = if (engineRan) Diagnostics.round(fuel) else 0.0, maxCoolant = max["coolant"], maxMotorTemp = max["front_motor_coil"],
            maxInverterTemp = max["front_inverter"], minCellV = minCell, restSpreadMv = a?.let(::spread)?.let(Diagnostics::round),
            maxSpreadMv = maxSpread?.let(Diagnostics::round), sampleCount = rows.size,
        )
        return trip.copy(findings = findings(trip))
    }

    fun chunks(tripId: String): List<TripChunk> = rows.chunked(600).mapIndexed { i, r -> TripChunk(tripId, i, COLUMNS, r) }

    private fun spread(s: Sample): Double? {
        val hi = s["cell_max"] ?: return null
        return (hi - (s["cell_min"] ?: return null)) * 1000
    }

    private fun findings(t: Trip): List<DriveFinding> = buildList {
        fun judge(key: String, v: Double?, watch: Double, bad: Double, below: Boolean = false) {
            if (v == null) return
            val x = if (below) -v else v
            val level = if (x > (if (below) -bad else bad)) Level.BAD else if (x > (if (below) -watch else watch)) Level.WATCH else return
            add(DriveFinding(key, level, v))
        }
        judge("coolant_hot", t.maxCoolant, 106.0, 113.0)
        judge("motor_hot", t.maxMotorTemp, 130.0, 155.0)
        judge("inverter_hot", t.maxInverterTemp, 90.0, 105.0)
        judge("cell_sag", t.minCellV, 3.3, 3.0, below = true)
        judge("cell_spread", t.maxSpreadMv, 80.0, 150.0)
        when (kind) {
            DriveKind.EV_RANGE -> when {
                engineRan -> add(DriveFinding("engine_started", Level.INFO))
                t.evRangeKm == null -> add(DriveFinding("range_too_short", Level.INFO))
                else -> add(DriveFinding("range", if (t.evRangeKm < 22) Level.WATCH else Level.OK, t.evRangeKm))
            }
            DriveKind.BATTERY_LOAD -> {
                val dip = (first?.get("cell_min") ?: 0.0) - (t.minCellV ?: 0.0)
                if (abs(dip) < 0.08) add(DriveFinding("load_too_light", Level.INFO))
            }
            DriveKind.WARM_UP -> when {
                !engineRan -> add(DriveFinding("engine_never_started", Level.INFO))
                warmAt == null -> add(DriveFinding(if (seconds > 900) "warm_slow" else "warm_unfinished", if (seconds > 900) Level.WATCH else Level.INFO, seconds / 60))
                else -> add(DriveFinding("warm_ok", if (warmAt!! > 900) Level.WATCH else Level.OK, warmAt!! / 60))
            }
            DriveKind.FREE -> Unit
        }
        if (none { it.level >= Level.WATCH }) add(0, DriveFinding("all_good", Level.OK))
    }

    companion object {
        val COLUMNS = listOf(
            "t", "speed", "rpm", "hv_soc", "hv_voltage", "hv_remaining_ah", "cell_min", "cell_max", "hv_max_output_kw", "hv_temp_max",
            "coolant", "front_motor_coil", "front_inverter", "front_motor_coolant", "rear_motor_coolant", "ecu_voltage", "fuel_level", "regen_level", "maf",
        )
    }
}
