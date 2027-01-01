package app.perdolet.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** ok: fine. watch: keep an eye on it. bad: act. info: shown without judgement. */
@Serializable
enum class Level {
    @SerialName("info") INFO, @SerialName("ok") OK, @SerialName("watch") WATCH, @SerialName("bad") BAD
}

@Serializable
enum class CheckKind {
    @SerialName("quick") QUICK, @SerialName("full") FULL, @SerialName("battery") BATTERY, @SerialName("codes") CODES
}

@Serializable
enum class DriveKind {
    @SerialName("free") FREE, @SerialName("ev_range") EV_RANGE, @SerialName("battery_load") BATTERY_LOAD, @SerialName("warm_up") WARM_UP
}

@Serializable
enum class CarSystem {
    @SerialName("hybrid") HYBRID, @SerialName("engine") ENGINE, @SerialName("motors") MOTORS,
    @SerialName("aux_battery") AUX_BATTERY, @SerialName("tyres") TYRES, @SerialName("electronics") ELECTRONICS
}

// Everything below is stored and synced as JSON. Distances km, temperatures °C, times epoch ms.

@Serializable
data class Vehicle(
    val name: String,
    val vin: String = "",
    val make: String = "Mitsubishi",
    val model: String = "Outlander PHEV",
    val year: Int = 2018,
    val odometerKm: Double? = null,
    val odometerAt: Long? = null,
    val nominalAh: Double = 40.0,
    /** Body colour: white, silver, gray, black, brown or red; empty while nobody has chosen it. */
    val color: String = "",
    val isDemo: Boolean = false,
)

@Serializable
data class OdometerEntry(val at: Long, val km: Double, val source: String)

@Serializable
data class ServiceItem(
    val key: String,
    val title: String? = null,
    val intervalKm: Int? = null,
    val intervalMonths: Int? = null,
    val enabled: Boolean = true,
    val custom: Boolean = false,
)

@Serializable
data class ServiceRecord(
    val at: Long,
    val km: Double? = null,
    val items: List<String> = emptyList(),
    val title: String? = null,
    val cost: Double? = null,
    val currency: String? = null,
    val place: String? = null,
    val notes: String? = null,
    val photos: List<String> = emptyList(),
)

@Serializable
data class Expense(
    val at: Long,
    val category: String,
    val amount: Double,
    val currency: String = "UAH",
    val km: Double? = null,
    val liters: Double? = null,
    val kwh: Double? = null,
    val notes: String? = null,
    val photos: List<String> = emptyList(),
)

@Serializable
data class Reading(val id: String, val value: Double, val unit: String, val level: Level = Level.INFO, val verified: Boolean = true)

@Serializable
data class Dtc(val code: String, val ecu: String, val state: String, val raw: String = "")

@Serializable
data class EcuStatus(val id: String, val address: String, val answered: Boolean, val codesRead: Boolean = false)

@Serializable
data class SystemState(val system: CarSystem, val level: Level, val reasons: List<String> = emptyList())

@Serializable
data class Scan(
    val startedAt: Long,
    val finishedAt: Long,
    val kind: CheckKind,
    val odometerKm: Double? = null,
    val score: Int? = null,
    val readings: List<Reading> = emptyList(),
    val cells: List<Double> = emptyList(),
    val dtcs: List<Dtc> = emptyList(),
    val ecus: List<EcuStatus> = emptyList(),
    val systems: List<SystemState> = emptyList(),
    val adapter: String = "",
    val profileVersion: Int = 0,
    val note: String? = null,
) {
    fun reading(id: String) = readings.firstOrNull { it.id == id }
}

@Serializable
data class RawLine(val t: Long, val h: String, val q: String, val r: String)

@Serializable
data class ScanRaw(val scanId: String, val log: List<RawLine>)

@Serializable
data class Fault(
    val at: Long,
    val title: String = "",
    val code: String? = null,
    val ecu: String? = null,
    val guide: String? = null,
    val status: String = "active",
    val notes: String? = null,
    val firstSeenAt: Long? = null,
    val lastSeenAt: Long? = null,
    val manual: Boolean = false,
)

@Serializable
data class DriveFinding(val key: String, val level: Level, val value: Double? = null)

@Serializable
data class Trip(
    val startedAt: Long,
    val finishedAt: Long,
    val kind: DriveKind,
    val distanceKm: Double = 0.0,
    val movingSeconds: Int = 0,
    val avgSpeed: Double = 0.0,
    val maxSpeed: Double = 0.0,
    val evSharePercent: Double? = null,
    val socStart: Double? = null,
    val socEnd: Double? = null,
    val batteryKwh: Double? = null,
    val evRangeKm: Double? = null,
    val fuelLiters: Double? = null,
    val maxCoolant: Double? = null,
    val maxMotorTemp: Double? = null,
    val maxInverterTemp: Double? = null,
    val minCellV: Double? = null,
    val restSpreadMv: Double? = null,
    val maxSpreadMv: Double? = null,
    val findings: List<DriveFinding> = emptyList(),
    val sampleCount: Int = 0,
)

@Serializable
data class TripChunk(val tripId: String, val index: Int, val columns: List<String>, val rows: List<List<Double?>>)

@Serializable
data class Advice(
    val at: Long,
    val title: String,
    val body: String,
    val priority: String = "info",
    val status: String = "new",
    val source: String = "",
)

fun hex(vararg bytes: Int): String = bytes.joinToString("") { it.toString(16).uppercase().padStart(2, '0') }
