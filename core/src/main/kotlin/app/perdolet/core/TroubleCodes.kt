package app.perdolet.core

/** Turns trouble-code replies of the three dialects found in this car into readable codes. */
object TroubleCodes {
    fun name(high: Int, low: Int): String {
        val letter = "PCBU"[high shr 6]
        return "$letter${(high shr 4) and 3}${(high and 0xF).toString(16)}${low.toString(16).padStart(2, '0')}".uppercase()
    }

    /** Services 03, 07 and 0A: 43 count hi lo hi lo… */
    fun generic(bytes: IntArray, ecu: String, state: String): List<Dtc> =
        bytes.drop(2).chunked(2).filter { it.size == 2 && (it[0] or it[1]) != 0 }
            .map { Dtc(name(it[0], it[1]), ecu, state, "%02X%02X".format(it[0], it[1])) }

    /** KWP 18: 58 count (hi lo status)… Status bits 5-6 say whether the fault is present now. */
    fun kwp(bytes: IntArray, ecu: String): List<Dtc> =
        bytes.drop(2).chunked(3).filter { it.size == 3 && (it[0] or it[1]) != 0 }.map {
            val state = when ((it[2] shr 5) and 3) { 3 -> "active"; 2 -> "pending"; else -> "stored" }
            Dtc(name(it[0], it[1]), ecu, state, "%02X%02X%02X".format(it[0], it[1], it[2]))
        }

    /** UDS 19 02: 59 02 mask (hi lo type status)… */
    fun uds(bytes: IntArray, ecu: String): List<Dtc> =
        bytes.drop(3).chunked(4).filter { it.size == 4 && (it[0] or it[1]) != 0 }.map {
            val state = when { it[3] and 0x01 != 0 -> "active"; it[3] and 0x08 != 0 -> "stored"; else -> "pending" }
            val type = if (it[2] == 0) "" else "-%02X".format(it[2])
            Dtc(name(it[0], it[1]) + type, ecu, state, "%02X%02X%02X%02X".format(it[0], it[1], it[2], it[3]))
        }

    private val rank = listOf("active", "stored", "permanent", "pending")

    /** The same code often shows up as stored, pending and permanent at once: keep the most serious. */
    fun merge(all: List<Dtc>): List<Dtc> =
        all.groupBy { it.ecu to it.code }.map { (_, same) -> same.minBy { rank.indexOf(it.state).let { i -> if (i < 0) 9 else i } } }
}

/** English descriptions of the standard powertrain codes, from fabiovila/OBDIICodes (MIT, © 2023 Fabio). */
object StandardCodes {
    private val texts: Map<String, String> by lazy {
        StandardCodes::class.java.getResourceAsStream("/trouble-codes-en.tsv")!!.bufferedReader().useLines { lines ->
            lines.filter { '\t' in it }.associate { it.substringBefore('\t') to it.substringAfter('\t') }
        }
    }
    fun describe(code: String): String? = texts[code.take(5)]
}
