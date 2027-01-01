package app.perdolet.core

import kotlinx.coroutines.delay
import kotlin.math.roundToInt
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.sin
import kotlin.random.Random

/** An adapter and a car in software: the demo mode and the tests talk to it exactly as to the real ones. */
class CarSimulator(
    private val profile: Profile,
    private val latencyMs: Long = 0,
    private val driving: Boolean = false,
    private val asleep: Boolean = false,
    /** Cheap clones: no flow control commands, or frames lost unless the car slows down. */
    private val noFlowControl: Boolean = false,
    private val losesFrames: Boolean = false,
    /** Says OK to flow control and then does not do it. */
    private val liesAboutFlowControl: Boolean = false,
    /** Cannot send a raw frame either, so long replies are out of reach. */
    private val noRawFrames: Boolean = false,
    /** Forgets all settings after this many requests to the car, as on a supply dip. */
    private val restartsAfter: Int = 0,
    /** Every so many requests the unit's answer does not come. */
    private val silentEvery: Int = 0,
    private val clock: () -> Long = ::nowMs,
) : ObdTransport {
    val values = HashMap(
        mapOf(
            "mil" to 0.0, "code_count" to 0.0, "engine_load" to 0.0, "coolant" to 41.0, "fuel_trim_short" to 1.6, "fuel_trim_long" to 3.1,
            "manifold_kpa" to 101.0, "rpm" to 0.0, "speed" to 0.0, "ignition_advance" to 5.0, "intake_temp" to 12.0, "maf" to 0.0, "throttle" to 14.0,
            "distance_with_mil" to 0.0, "fuel_level" to 62.0, "warmups_since_clear" to 47.0, "distance_since_clear" to 2140.0, "barometer" to 101.0,
            "catalyst_temp" to 38.0, "ecu_voltage" to 14.2, "ambient_temp" to 4.0, "selector_p" to 1.0, "regen_level" to 0.0,
            "hv_soc" to 74.0, "hv_soc_display" to 76.0, "cell_max_id" to 36.0, "cell_min_id" to 61.0, "hv_temp_max" to 19.0, "hv_temp_min" to 16.0,
            "cell_resistance_max" to 1.6, "cell_resistance_min" to 1.4, "hv_capacity_ah" to 32.4, "hv_max_charge_kw" to 39.0, "hv_max_output_kw" to 60.0,
            "hv_fan" to 0.0, "front_motor_coolant" to 24.0, "front_motor_rpm" to 0.0, "front_motor_coil" to 27.0, "front_inverter" to 25.0,
            "front_inverter_cap" to 24.0, "rear_motor_coolant" to 23.0, "rear_motor_rpm" to 0.0, "rear_inverter_voltage" to 316.0,
            "charges_110v" to 212.0, "charges_220v" to 864.0, "climate_current" to 0.0, "climate_voltage" to 316.0, "cabin_temp" to 14.0,
            "odometer_raw" to 148_320.0, "odometer_awc_raw" to 148_320.0, "fuel_dash" to 62.0, "service_in_km" to 4200.0, "service_in_months" to 5.0,
            "tyre_front_left" to 2.55, "tyre_front_right" to 2.52, "tyre_rear_left" to 2.48, "tyre_rear_right" to 2.13,
            "tyre_temp_front_left" to 8.0, "tyre_temp_front_right" to 8.0, "tyre_temp_rear_left" to 7.0, "tyre_temp_rear_right" to 7.0,
        ),
    )
    val codes = HashMap<String, MutableList<Triple<Int, Int, Int>>>().apply {
        put("phev", mutableListOf(Triple(0xC1, 0x41, 0)))
    }
    private val started = clock()
    private var header = "7DF"
    private var filter = ""
    private var gap = 0
    private var raw = false
    private var waitingFrames = emptyList<String>()
    private var asked = 0
    /** Everything sent to the car: address and request. */
    val sent = ArrayList<Pair<String, String>>()
    private val noise = Random(7)
    private val cellOffsets = DoubleArray(80) { (noise.nextDouble() - 0.5) * 0.008 }.also { it[60] = -0.019; it[35] = 0.006 }

    override suspend fun exchange(command: String, timeoutMs: Long): String {
        if (latencyMs > 0) delay(latencyMs)
        val c = command.uppercase().replace(" ", "")
        if (!c.startsWith("AT")) return car(c)
        return when {
            c == "ATZ" -> { raw = false; "\r\rELM327 v1.5" }
            c == "ATCAF0" || c == "ATCAF1" -> if (noRawFrames) "?" else { raw = c.last() == '0'; "OK" }
            c == "ATI" -> "ELM327 v1.5"
            c == "ATRV" -> "${((if (asleep) 12.4 else values.getValue("ecu_voltage")) * 10).roundToInt() / 10.0}V"
            c.startsWith("ATFC") && noFlowControl -> "?"
            c.startsWith("ATFCSD") -> { gap = c.takeLast(2).toInt(16); "OK" }
            c.startsWith("ATSH") -> { header = c.drop(4); "OK" }
            c.startsWith("ATCRA") -> { filter = c.drop(5); "OK" }
            else -> "OK"
        }
    }

    override suspend fun listen(command: String, ms: Long): String {
        if (latencyMs > 0) delay(ms)
        return if (asleep) "NO DATA" else "6080102030405060708\r7BC0102\r7BC0102\r6F3010203"
    }

    override fun close() = Unit

    private fun car(question: String): String {
        asked++
        if (asked == restartsAfter) { header = "7DF"; filter = ""; raw = false; return "\r\rELM327 v1.5" }
        if (raw && question.startsWith("30")) return waitingFrames.joinToString("\r").ifEmpty { "NO DATA" }.also { waitingFrames = emptyList() }
        val request = if (raw) question.drop(2).take(question.take(2).toInt(16) * 2) else question
        sent += header to request
        if (silentEvery > 0 && asked % silentEvery == 0) return "NO DATA"
        val ecus = profile.ecus.filter { it.tx == header && it.rx == filter }
        val ecu = ecus.firstOrNull() ?: return "NO DATA"
        if (asleep) return "NO DATA"
        if (driving) drive()
        val service = request.take(2)
        val reply: IntArray = when {
            service == "01" && request in listOf("0100", "0120", "0140") -> supported(ecu.id, request.drop(2).toInt(16)) ?: return "NO DATA"
            service in listOf("03", "07", "0A") -> codeReply(service, ecu.id) ?: return "NO DATA"
            service == "04" -> { codes.remove(ecu.id); intArrayOf(0x44) }
            service == "14" -> { codes.remove(ecu.id); intArrayOf(0x54, 0xFF, 0x00) }
            request == "1800FF00" -> codes[ecu.id].orEmpty().let { l -> intArrayOf(0x58, l.size) + l.flatMap { listOf(it.first, it.second, it.third) } }
            service == "10" -> intArrayOf(0x50, request.drop(2).toInt(16))
            service == "3E" -> intArrayOf(0x7E, 0)
            request == "0902" -> intArrayOf(0x49, 0x02, 0x01) + "JA4DEM00000000000".map { it.code }
            else -> profile.commands.firstOrNull { it.request == request && it.ecu in ecus.map(Ecu::id) }?.let(::answer)
                ?: intArrayOf(0x7F, service.toInt(16), 0x12)
        }
        return frames(ecu.rx, reply)
    }

    private fun answer(c: Command): IntArray {
        val bits = c.signals.maxOf { it.bit + it.len * it.repeat }
        val bytes = IntArray(c.echo + (bits + 7) / 8)
        c.request.chunked(2).forEachIndexed { i, h -> bytes[i] = h.toInt(16) }
        bytes[0] += 0x40
        val sag = values["sag"] ?: 0.0
        val base = 3.55 + 0.0055 * values.getValue("hv_soc")
        val cells = List(80) { Diagnostics.round(base + cellOffsets[it] * (1 + sag * 2.2) - sag * 0.22) }
        for (s in c.signals) {
            if (s.id == "cell") { cells.forEachIndexed { i, v -> s.encode(v, bytes, c.echo, i) }; continue }
            val v = when (s.id) {
                "cell_max" -> cells.max(); "cell_min" -> cells.min(); "cell_avg" -> cells.average()
                "cell_spread_mv" -> (cells.max() - cells.min()) * 1000
                "hv_voltage" -> cells.sum()
                "hv_remaining_ah" -> values.getValue("hv_capacity_ah") * values.getValue("hv_soc") / 100
                else -> values[s.id] ?: 0.0
            }
            for (i in 0 until s.repeat) s.encode(v, bytes, c.echo, i)
        }
        return bytes
    }

    /** City and a bit of highway in a five-minute loop; the engine joins in on the fast part. */
    private fun drive() {
        val t = (clock() - started) / 1000.0
        val loop = t % 300
        val shape = max(0.0, sin(loop / 300 * PI * 6)) * (if (loop > 180) 92.0 else 54.0)
        val speed = if (t < 4) 0.0 else shape
        values["speed"] = speed
        val rising = if (t < 4) 0.0 else speed - max(0.0, sin((loop - 1) / 300 * PI * 6)) * (if (loop > 180) 92.0 else 54.0)
        values["sag"] = (rising / 6).coerceIn(0.0, 1.0)
        val engine = speed > 70
        values["rpm"] = if (engine) 1900 + speed * 9 else 0.0
        values["maf"] = if (engine) 14.0 else 0.0
        values["front_motor_rpm"] = speed * 90
        values["rear_motor_rpm"] = speed * 78
        values["hv_soc"] = max(28.0, 74.0 - t * 0.02)
        values["coolant"] = minOf(88.0, 41 + t * 0.12)
        values["front_motor_coil"] = minOf(74.0, 27 + t * 0.09)
        values["front_inverter"] = minOf(52.0, 25 + t * 0.06)
        values["selector_p"] = 0.0; values["selector_d"] = 1.0; values["regen_level"] = 3.0
    }

    private fun supported(ecu: String, base: Int): IntArray? {
        val pids = profile.commands.filter { it.ecu == ecu && it.request.startsWith("01") }.map { it.request.drop(2).toInt(16) } + listOf(0x20, 0x40)
        if (ecu != "engine") return null
        val out = intArrayOf(0x41, base, 0, 0, 0, 0)
        for (p in pids) { val i = p - base - 1; if (i in 0..31) out[2 + i / 8] = out[2 + i / 8] or (1 shl (7 - i % 8)) }
        return out
    }

    private fun codeReply(service: String, ecu: String): IntArray? {
        if (ecu != "engine" && ecu != "phev") return null
        val list = if (service == "03") codes[ecu].orEmpty() else emptyList()
        return intArrayOf(service.toInt(16) + 0x40, list.size) + list.flatMap { listOf(it.first, it.second) }
    }

    private fun frames(rx: String, m: IntArray): String {
        fun line(b: List<Int>) = rx + b.joinToString("") { hex(it) }
        if (m.size <= 7) return line(listOf(m.size) + m.toList() + List(7 - m.size) { 0 })
        val first = line(listOf(0x10 or (m.size shr 8), m.size and 0xFF) + m.take(6))
        val cut = (noFlowControl || liesAboutFlowControl) && !filter.startsWith("7E")
        val rest = m.drop(6).chunked(7).mapIndexed { i, b -> line(listOf(0x20 or ((i + 1) and 0xF)) + b + List(7 - b.size) { 0 }) }
        if (raw || cut) { if (raw) waitingFrames = rest; return first }
        return (listOf(first) + if (losesFrames && gap == 0) rest.filterIndexed { i, _ -> i != 2 } else rest).joinToString("\r")
    }
}
