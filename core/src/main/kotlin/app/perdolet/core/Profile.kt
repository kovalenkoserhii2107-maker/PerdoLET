package app.perdolet.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlin.math.roundToLong

val PerdoJson = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true; coerceInputValues = true }

/**
 * How to read this car. It is data, not code, so a formula proven wrong on the real car can be fixed
 * from the cloud without a new APK. Raw replies are always kept, so old checks can be decoded again.
 */
@Serializable
data class Profile(val version: Int, val ecus: List<Ecu>, val commands: List<Command>) {
    fun ecu(id: String) = ecus.first { it.id == id }
    fun command(id: String) = commands.first { it.id == id }

    companion object {
        fun parse(text: String): Profile = PerdoJson.decodeFromString<Profile>(text).also { p ->
            require(p.ecus.isNotEmpty() && p.commands.all { c -> p.ecus.any { it.id == c.ecu } })
            require(p.commands.all { c -> c.request.length >= 4 && READ_ONLY.any(c.request::startsWith) }) { "Only read requests are allowed" }
        }
        /** 01 live data, 21/22 manufacturer data: none of these changes anything in the car. */
        private val READ_ONLY = listOf("01", "21", "22")
        val builtIn: Profile by lazy {
            parse(Profile::class.java.getResource("/outlander-phev.json")!!.readText())
        }
    }
}

/** session: a KWP diagnostic session the unit wants first. clearable: whether its codes may be erased from the app. */
@Serializable
data class Ecu(val id: String, val tx: String, val rx: String, val session: String? = null, val clearable: Boolean = true)

@Serializable
data class Command(val id: String, val ecu: String, val request: String, val signals: List<Signal>) {
    /** Bytes that echo the request in the reply: 61 01, 62 0E 01 and so on. */
    val echo: Int get() = request.length / 2
}

/** value = raw * mul / div + add, raw taken from `bit` (counted from the first byte after the echo). */
@Serializable
data class Signal(
    val id: String,
    val bit: Int = 0,
    val len: Int = 8,
    val mul: Double = 1.0,
    val div: Double = 1.0,
    val add: Double = 0.0,
    val unit: String = "",
    val min: Double? = null,
    val max: Double? = null,
    val littleEndian: Boolean = false,
    val verified: Boolean = true,
    /** More than 1 for lists such as the 80 cell voltages: ids become cell_1, cell_2… */
    val repeat: Int = 1,
) {
    fun decode(bytes: IntArray, echo: Int): List<Pair<String, Double>> = (0 until repeat).mapNotNull { i ->
        val raw = raw(bytes, echo * 8 + bit + i * len) ?: return@mapNotNull null
        val value = raw * mul / div + add
        if ((min != null && value < min) || (max != null && value > max)) return@mapNotNull null
        (if (repeat > 1) "${id}_${i + 1}" else id) to value
    }

    private fun raw(bytes: IntArray, from: Int): Long? {
        if (from + len > bytes.size * 8) return null
        if (littleEndian) return (0 until len / 8).sumOf { bytes[from / 8 + it].toLong() shl (8 * it) }
        var v = 0L
        for (b in from until from + len) v = (v shl 1) or ((bytes[b / 8] shr (7 - b % 8)) and 1).toLong()
        return v
    }

    /** The reverse of decode; the simulator builds its replies with it. */
    fun encode(value: Double, bytes: IntArray, echo: Int, index: Int = 0) {
        val limit = if (len >= 62) Long.MAX_VALUE else (1L shl len) - 1
        val raw = ((value - add) * div / mul).roundToLong().coerceIn(0, limit)
        val from = echo * 8 + bit + index * len
        if (littleEndian) {
            for (k in 0 until len / 8) bytes[from / 8 + k] = ((raw shr (8 * k)) and 0xFF).toInt()
            return
        }
        for (k in 0 until len) {
            val b = from + k
            if ((raw shr (len - 1 - k)) and 1L == 1L) bytes[b / 8] = bytes[b / 8] or (1 shl (7 - b % 8))
        }
    }
}
