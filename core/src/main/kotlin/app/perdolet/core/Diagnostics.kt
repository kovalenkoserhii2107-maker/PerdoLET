package app.perdolet.core

import kotlin.math.roundToLong
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlin.math.abs

enum class CheckStep { CONNECT, CODES, BATTERY, CELLS, MOTORS, ENGINE, BODY, SEARCH, ANALYSE }

data class CheckProgress(val step: CheckStep, val fraction: Float, val detail: String = "")

/** The adapter answers but the car does not: the power button is off. */
class CarAsleep : Exception()
class CarMoving : Exception()

data class CheckResult(val scan: Scan, val raw: List<RawLine>, val vin: String?)

class Diagnostics(
    private val elm: Elm327,
    private val profile: Profile,
    private val clock: () -> Long = ::nowMs,
) {
    private val readings = LinkedHashMap<String, Reading>()
    private val supported = HashMap<String, Set<Int>>()
    /** Ranges of standard values for which the car has told us what it supports. */
    private val listed = HashSet<String>()
    private val sessionAt = HashMap<String, Long>()
    private var cells = emptyList<Double>()

    suspend fun run(
        kind: CheckKind, nominalAh: Double, lastOdometerKm: Double?, onProgress: (CheckProgress) -> Unit = {},
    ): CheckResult {
        val started = clock()
        elm.log.clear(); readings.clear(); supported.clear(); listed.clear(); sessionAt.clear(); cells = emptyList()
        suspend fun step(s: CheckStep, f: Float, detail: String = "") {
            currentCoroutineContext().ensureActive()
            onProgress(CheckProgress(s, f, detail))
        }

        step(CheckStep.CONNECT, 0f)
        elm.socketVoltage()?.let { put("aux_voltage", it, "V") }
        wakeUp()
        read("speed"); read("rpm")
        if ((value("speed") ?: 0.0) > 0) throw CarMoving()
        val vin = readVin()

        val dtcs = ArrayList<Dtc>()
        val ecus = ArrayList<EcuStatus>()
        if (kind != CheckKind.BATTERY) {
            val list = profile.ecus.distinctBy { it.tx }
            list.forEachIndexed { i, ecu ->
                step(CheckStep.CODES, 0.05f + 0.35f * i / list.size, ecu.id)
                val (status, codes) = readCodes(ecu)
                ecus += status; dtcs += codes
            }
            read("status")
        }
        if (kind != CheckKind.CODES) {
            step(CheckStep.BATTERY, 0.42f)
            read("battery")
            value("hv_capacity_ah")?.let { put("hv_soh", it / nominalAh * 100, "%") }
            step(CheckStep.CELLS, 0.48f)
            read("cells")
            read("charges")
            if (kind != CheckKind.QUICK) { read("capacity_history"); read("capacity_history_km"); read("climate_hv") }
        }
        if (kind == CheckKind.QUICK || kind == CheckKind.FULL) {
            step(CheckStep.MOTORS, 0.56f)
            listOf("front_cool", "front", "rear_cool", "rear").forEach { read(it) }
            step(CheckStep.ENGINE, 0.64f)
            listOf("coolant", "ltft", "ecu_v", "fuel", "ambient", "clr_dist", "mil_dist").forEach { read(it) }
            if (kind == CheckKind.FULL) listOf("load", "stft", "map", "timing", "iat", "maf", "throttle", "warmups", "baro", "cat").forEach { read(it) }
            step(CheckStep.BODY, 0.74f)
            listOf("odometer", "odometer_awc", "service_in", "tyre_fl", "tyre_fr", "tyre_rl", "tyre_rr").forEach { read(it) }
            // Some cars keep the tyres in the keyless entry unit.
            if (TYRES.none { value(it) != null }) listOf("tyre_fl_keyless", "tyre_fr_keyless", "tyre_rl_keyless", "tyre_rr_keyless").forEach { read(it) }
            if (kind == CheckKind.FULL) { read("cabin"); read("dash_fuel") }
        } else {
            read("odometer")
        }
        val odometer = odometerKm(value("odometer_raw") ?: value("odometer_awc_raw"), lastOdometerKm)
        readings.remove("odometer_raw"); readings.remove("odometer_awc_raw")

        if (kind == CheckKind.FULL) {
            step(CheckStep.SEARCH, 0.8f)
            val unknown = candidates()
            elm.replyWindow(100)
            try {
                var answeredFrom = ""
                unknown.forEachIndexed { i, ecu ->
                    if (ecu.tx == answeredFrom) return@forEachIndexed
                    if (i % 8 == 0) step(CheckStep.SEARCH, 0.8f + 0.18f * i / unknown.size)
                    val r = elm.request(ecu.tx, ecu.rx, "3E00", 1200)
                    if (r is ObdReply.Data || r is ObdReply.Refused) {
                        elm.replyWindow(400)
                        val (status, codes) = readCodes(ecu)
                        ecus += status; dtcs += codes
                        answeredFrom = ecu.rx
                        elm.replyWindow(100)
                    }
                }
            } finally {
                elm.replyWindow(400)
            }
        }

        step(CheckStep.ANALYSE, 0.99f)
        val scan = Assessment.assess(
            Scan(
                startedAt = started, finishedAt = clock(), kind = kind, odometerKm = odometer,
                readings = readings.values.toList(), cells = cells, dtcs = TroubleCodes.merge(dtcs), ecus = ecus,
                adapter = elm.info?.let { "${it.name}${if (it.flowControl) "" else " (no flow control)"}" }.orEmpty(),
                profileVersion = profile.version,
            ),
        )
        onProgress(CheckProgress(CheckStep.ANALYSE, 1f))
        return CheckResult(scan, elm.log.map { RawLine(it.at - started, it.tx, it.command, it.reply) }, vin)
    }

    private suspend fun wakeUp() {
        readSupported("engine")
        // The first question after plugging in can be lost while the adapter joins the car's network.
        if (supported["engine"].isNullOrEmpty()) { delay(700); readSupported("engine") }
        if (supported["engine"].isNullOrEmpty()) throw CarAsleep()
    }

    /** Erases stored codes. Refuses while the car moves or the engine runs. Returns units that confirmed. */
    suspend fun clearCodes(ecuIds: Set<String>): Set<String> {
        wakeUp()
        read("speed"); read("rpm")
        val speed = value("speed") ?: throw IOException("Speed is unknown")
        val rpm = value("rpm") ?: throw IOException("Engine speed is unknown")
        if (speed > 0 || rpm > 0) throw CarMoving()
        return profile.ecus.filter { it.id in ecuIds && it.clearable }.filter { ecu ->
            val tries = if (ecu.id in GENERIC) listOf("04") else listOf("14FF00", "14FFFFFF")
            tries.any { ask(ecu, it, 5000) is ObdReply.Data } ||
                ecu.id !in GENERIC && ecu.session == null && ask(ecu, "1092") is ObdReply.Data && tries.any { ask(ecu, it, 5000) is ObdReply.Data }
        }.map { it.id }.toSet()
    }

    private suspend fun readCodes(ecu: Ecu): Pair<EcuStatus, List<Dtc>> {
        fun done(read: Boolean, codes: List<Dtc> = emptyList(), alive: Boolean = true) = EcuStatus(ecu.id, ecu.tx, alive, read) to codes
        if (ecu.id in GENERIC) {
            var alive = false
            val found = listOf("03" to "stored", "07" to "pending", "0A" to "permanent").flatMap { (service, state) ->
                when (val r = ask(ecu, service, patient = service == "03")) {
                    is ObdReply.Data -> { alive = true; TroubleCodes.generic(r.bytes, ecu.id, state) }
                    is ObdReply.Refused -> { alive = true; emptyList() }
                    else -> emptyList()
                }
            }
            return done(alive, found, alive)
        }
        val first = ask(ecu, "1800FF00", patient = true)
        if (first is ObdReply.Data) return done(true, TroubleCodes.kwp(first.bytes, ecu.id))
        if (first !is ObdReply.Refused && first != ObdReply.Incomplete) return done(false, alive = false)
        if (ecu.session == null && ask(ecu, "1092") is ObdReply.Data) {
            (ask(ecu, "1800FF00") as? ObdReply.Data)?.let { return done(true, TroubleCodes.kwp(it.bytes, ecu.id)) }
        }
        (ask(ecu, "1902FF") as? ObdReply.Data)?.let { return done(true, TroubleCodes.uds(it.bytes, ecu.id)) }
        return done(false)
    }

    private suspend fun ask(ecu: Ecu, payload: String, timeoutMs: Long = 2500, patient: Boolean = false): ObdReply {
        if (ecu.session != null && clock() - (sessionAt[ecu.id] ?: 0) > 2500) {
            elm.request(ecu.tx, ecu.rx, "10${ecu.session}")
        }
        return elm.request(ecu.tx, ecu.rx, payload, timeoutMs, patient).also { sessionAt[ecu.id] = clock() }
    }

    private suspend fun read(commandId: String) {
        currentCoroutineContext().ensureActive()
        val c = profile.commands.firstOrNull { it.id == commandId } ?: return
        // Skip only what the car itself said it does not have; a lost answer is not a "no".
        if (c.request.startsWith("01")) {
            val pid = c.request.substring(2).toInt(16)
            if ("${c.ecu}:${(pid - 1) / 0x20}" in listed && pid !in supported[c.ecu].orEmpty()) return
        }
        val bytes = (ask(profile.ecu(c.ecu), c.request, patient = commandId in IMPORTANT) as? ObdReply.Data)?.bytes ?: return
        for (s in c.signals) {
            val values = s.decode(bytes, c.echo)
            if (s.id == "cell") cells = values.map { it.second }.takeIf { it.size == s.repeat }.orEmpty()
            else values.forEach { (id, v) -> put(id, v, s.unit, s.verified) }
        }
    }

    private suspend fun readSupported(ecuId: String) {
        val found = HashSet<Int>()
        for (base in listOf(0x00, 0x20, 0x40)) {
            val r = ask(profile.ecu(ecuId), "01" + hex(base), patient = true) as? ObdReply.Data ?: break
            if (r.bytes.size < 6) break
            listed += "$ecuId:${base / 0x20}"
            for (i in 0 until 32) if ((r.bytes[2 + i / 8] shr (7 - i % 8)) and 1 == 1) found += base + i + 1
            if (base + 0x20 !in found) { for (b in base + 0x20..0x40 step 0x20) listed += "$ecuId:${b / 0x20}"; break }
        }
        supported[ecuId] = found
    }

    private suspend fun readVin(): String? {
        val r = ask(profile.ecu("engine"), "0902") as? ObdReply.Data ?: return null
        return r.bytes.drop(3).filter { it in 0x30..0x5A }.map { it.toChar() }.joinToString("").takeIf { it.length == 17 }
    }

    private fun put(id: String, v: Double, unit: String, verified: Boolean = true) { readings[id] = Reading(id, round(v), unit, verified = verified) }
    private fun value(id: String) = readings[id]?.value

    /**
     * Addresses where Mitsubishi puts control units and that the profile does not know. Numbers the car uses for its own
     * messages are left alone: first listen, then ask. If the adapter cannot listen, there is no search.
     */
    private suspend fun candidates(): List<Ecu> {
        val busy = (elm.idsInUse('6') ?: return emptyList()) + (elm.idsInUse('7') ?: return emptyList()) + OWN_MESSAGES
        val used = profile.ecus.flatMap { listOf(it.tx, it.rx) }.toSet() + busy
        fun hex(v: Int) = v.toString(16).uppercase()
        val comfort = (0x600..0x6F8 step 8).map { Ecu("x${hex(it)}", hex(it), hex(0x500 + (it - 0x600) / 8)) }
        val drive = (0x700..0x7DD).map { Ecu("x${hex(it)}", hex(it), hex(it + 1)) }
        val power = (0x7E1..0x7E7).map { Ecu("x${hex(it)}", hex(it), hex(it + 8)) }
        return (comfort + drive + power).filter { it.tx !in used && it.rx !in used }
    }

    companion object {
        /** Units that follow the emissions standard and use services 03, 07, 0A and 04. */
        private val GENERIC = setOf("engine", "phev")
        private val IMPORTANT = setOf("speed", "rpm", "battery", "cells", "odometer")
        private val TYRES = listOf("tyre_front_left", "tyre_front_right", "tyre_rear_left", "tyre_rear_right")
        /** Seen as the car's own traffic in recordings of an Outlander PHEV. */
        private val OWN_MESSAGES = setOf("608", "668", "732", "733", "734", "735", "75A", "75B", "7BC")
        private const val MILE = 1.609344

        fun round(v: Double) = (v * 1000).roundToLong() / 1000.0

        /** A US car may report miles. If the number only makes sense as miles, convert it. */
        fun odometerKm(raw: Double?, lastKnownKm: Double?): Double? {
            if (raw == null || lastKnownKm == null || lastKnownKm < 1000) return raw
            val asMiles = raw * MILE
            val fitsKm = raw >= lastKnownKm * 0.97
            return if (!fitsKm && abs(asMiles - lastKnownKm) < lastKnownKm * 0.15) asMiles.roundToLong().toDouble() else raw
        }
    }
}
