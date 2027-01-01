package app.perdolet.core

import kotlin.math.abs
import kotlin.math.roundToInt

/** [offsetsMv]: how far each cell is from the typical one. */
class CellReport(val level: Level, val gapMv: Int, val offsetsMv: List<Int>, val levels: List<Level>) {
    val low get() = levels.indices.filter { levels[it] != Level.OK && offsetsMv[it] < 0 }.sortedBy { offsetsMv[it] }
    val high get() = levels.indices.filter { levels[it] != Level.OK && offsetsMv[it] > 0 }.sortedByDescending { offsetsMv[it] }
}

/** Judges readings. Anything not yet confirmed on the real car is shown but never judged. */
object Assessment {
    fun assess(scan: Scan): Scan {
        val running = (scan.reading("rpm")?.value ?: 0.0) > 400
        val leveled = scan.readings.map { if (it.verified) it.copy(level = level(it.id, it.value, running)) else it.copy(level = Level.INFO) }
            .let(::compareTyres)
        val levels = leveled.associateBy { it.id }
        val systems = CarSystem.entries.mapNotNull { system ->
            val judged = READINGS.getValue(system).mapNotNull { levels[it] }.filter { it.level != Level.INFO }
            val codes = scan.dtcs.filter { systemOf(it) == system }
            val codesWereRead = scan.ecus.any { it.codesRead && ECUS[it.id] == system }
            if (judged.isEmpty() && codes.isEmpty() && !codesWereRead) return@mapNotNull null
            val worst = (judged.map { it.level } + codes.map(::severity)).maxOrNull() ?: Level.OK
            SystemState(
                system, worst,
                codes.map { "code:${it.code}" } + judged.filter { it.level >= Level.WATCH }.map { "reading:${it.id}" },
            )
        }
        val penalty = systems.sumOf { s ->
            val each = s.reasons.size.coerceAtMost(3)
            when (s.level) { Level.BAD -> 18 + 4 * each; Level.WATCH -> 4 + 3 * each; else -> 0 }.toInt()
        }
        val score = if (scan.kind == CheckKind.QUICK || scan.kind == CheckKind.FULL) (100 - penalty).coerceAtLeast(5) else null
        return scan.copy(readings = leveled, systems = systems, score = score)
    }

    fun severity(d: Dtc): Level = when {
        d.state == "pending" -> Level.WATCH
        d.code.take(3) in setOf("P0A", "P1A", "P03") || d.code.startsWith("C") && d.ecu == "brakes" -> Level.BAD
        else -> Level.WATCH
    }

    fun level(id: String, v: Double, engineRunning: Boolean = false): Level = when (id) {
        "hv_soh" -> low(v, 80.0, 70.0)
        "cell_spread_mv" -> high(v, 20.0, 40.0)
        "cell_min" -> low(v, 3.3, 3.0)
        "cell_resistance_max" -> Level.INFO
        // Above 13 V the charger is holding the 12 V battery up, so the number says nothing about its health.
        "aux_voltage" -> if (v >= 13.0) (if (v > 15.2) Level.BAD else Level.OK) else low(v, 12.3, 11.9)
        "coolant" -> high(v, 104.0, 112.0)
        "fuel_trim_long" -> if (engineRunning) high(abs(v), 10.0, 20.0) else Level.INFO
        "mil" -> if (v > 0) Level.BAD else Level.OK
        "front_motor_coolant", "rear_motor_coolant" -> high(v, 65.0, 75.0)
        "front_motor_coil" -> high(v, 120.0, 150.0)
        "front_inverter" -> high(v, 85.0, 100.0)
        "tyre_front_left", "tyre_front_right", "tyre_rear_left", "tyre_rear_right" ->
            if (v < 1.8) Level.BAD else if (v < 2.2 || v > 3.1) Level.WATCH else Level.OK
        else -> Level.INFO
    }

    /**
     * Which cells stand out. The pack as a whole is judged by the gap between its strongest and weakest cell;
     * inside an uneven pack a cell is marked when it is further from the typical one than half of that limit.
     */
    fun cells(volts: List<Double>): CellReport {
        val typical = volts.sorted().let { s -> (s[(s.size - 1) / 2] + s[s.size / 2]) / 2 }
        val offsets = volts.map { ((it - typical) * 1000).roundToInt() }
        val gap = ((volts.max() - volts.min()) * 1000).roundToInt()
        val pack = level("cell_spread_mv", gap.toDouble())
        val levels = offsets.map { mv ->
            val far = abs(mv)
            if (pack == Level.OK || far <= 10) Level.OK else if (pack == Level.BAD && far > 20) Level.BAD else Level.WATCH
        }
        return CellReport(pack, gap, offsets, levels)
    }

    private fun high(v: Double, watch: Double, bad: Double) = if (v > bad) Level.BAD else if (v > watch) Level.WATCH else Level.OK
    private fun low(v: Double, watch: Double, bad: Double) = if (v < bad) Level.BAD else if (v < watch) Level.WATCH else Level.OK

    /** One tyre noticeably softer than its pair usually means a slow puncture. */
    private fun compareTyres(all: List<Reading>): List<Reading> {
        val soft = listOf("tyre_front_left" to "tyre_front_right", "tyre_rear_left" to "tyre_rear_right").mapNotNull { (a, b) ->
            val x = all.firstOrNull { it.id == a }
            val y = all.firstOrNull { it.id == b }
            if (x == null || y == null || abs(x.value - y.value) < 0.3) null else if (x.value < y.value) a else b
        }
        return all.map { if (it.id in soft && it.level == Level.OK) it.copy(level = Level.WATCH) else it }
    }

    private val READINGS = mapOf(
        CarSystem.HYBRID to listOf("hv_soh", "cell_spread_mv", "cell_min"),
        CarSystem.ENGINE to listOf("mil", "coolant", "fuel_trim_long"),
        CarSystem.MOTORS to listOf("front_motor_coolant", "front_motor_coil", "front_inverter", "rear_motor_coolant"),
        CarSystem.AUX_BATTERY to listOf("aux_voltage"),
        CarSystem.TYRES to listOf("tyre_front_left", "tyre_front_right", "tyre_rear_left", "tyre_rear_right"),
        CarSystem.ELECTRONICS to emptyList(),
    )

    private val ECUS = mapOf(
        "battery" to CarSystem.HYBRID, "phev" to CarSystem.HYBRID, "charger" to CarSystem.HYBRID, "ev_unit" to CarSystem.HYBRID,
        "engine" to CarSystem.ENGINE, "motor_front" to CarSystem.MOTORS, "motor_rear" to CarSystem.MOTORS, "tpms" to CarSystem.TYRES,
        "body" to CarSystem.ELECTRONICS, "brakes" to CarSystem.ELECTRONICS,
    )

    fun systemOf(d: Dtc): CarSystem = ECUS[d.ecu] ?: CarSystem.ELECTRONICS
}
