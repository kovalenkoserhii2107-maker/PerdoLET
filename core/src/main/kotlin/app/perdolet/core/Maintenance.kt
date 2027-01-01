package app.perdolet.core

import kotlin.math.roundToInt

enum class ServiceStatus { UNKNOWN, OK, SOON, OVERDUE }

data class ServiceState(
    val item: ServiceItem, val status: ServiceStatus, val used: Double?, val kmLeft: Double?, val daysLeft: Int?, val last: ServiceRecord?,
)

object Maintenance {
    private const val DAY = 86_400_000.0
    private const val MONTH = 30.4375 * DAY

    /**
     * Normal use. Intervals: Mitsubishi's Outlander PHEV MY18 schedule (2.0 engine). Transaxle oil and tyre
     * rotation: Mitsubishi's North American PHEV manual. 12 V battery, air conditioning and wipers are
     * common practice, not a Mitsubishi requirement.
     */
    val defaults = listOf(
        ServiceItem("engine_oil", intervalKm = 15_000, intervalMonths = 12),
        ServiceItem("oil_filter", intervalKm = 15_000, intervalMonths = 12),
        ServiceItem("cabin_filter", intervalKm = 15_000, intervalMonths = 12),
        ServiceItem("air_filter", intervalKm = 45_000, intervalMonths = 36),
        ServiceItem("brake_fluid", intervalKm = 30_000, intervalMonths = 24),
        ServiceItem("brake_pads", intervalKm = 15_000, intervalMonths = 12),
        ServiceItem("tyre_rotation", intervalKm = 12_000),
        ServiceItem("suspension", intervalKm = 15_000, intervalMonths = 12),
        ServiceItem("transaxle_front", intervalKm = 48_000),
        ServiceItem("transaxle_rear", intervalKm = 48_000),
        ServiceItem("spark_plugs", intervalKm = 90_000),
        ServiceItem("coolant_engine", intervalKm = 165_000, intervalMonths = 96),
        ServiceItem("fuel_filter", intervalKm = 150_000, intervalMonths = 120),
        ServiceItem("battery_12v", intervalMonths = 60),
        ServiceItem("drive_belt", intervalKm = 48_000, intervalMonths = 24, enabled = false),
        ServiceItem("coolant_ev", intervalMonths = 240, enabled = false),
        ServiceItem("ac_service", intervalMonths = 24, enabled = false),
        ServiceItem("wipers", intervalMonths = 12, enabled = false),
    )

    fun status(items: List<ServiceItem>, history: List<ServiceRecord>, odometerKm: Double?, now: Long): List<ServiceState> =
        items.filter { it.enabled }.map { item ->
            val last = history.filter { item.key in it.items }.maxByOrNull { it.at }
            val kmLeft = if (item.intervalKm != null && last?.km != null && odometerKm != null) last.km + item.intervalKm - odometerKm else null
            val daysLeft = if (item.intervalMonths != null && last != null) ((last.at + item.intervalMonths * MONTH - now) / DAY).roundToInt() else null
            val used = listOfNotNull(
                kmLeft?.let { 1 - it / item.intervalKm!! },
                daysLeft?.let { 1 - it * DAY / (item.intervalMonths!! * MONTH) },
            ).maxOrNull()
            val status = when {
                used == null -> ServiceStatus.UNKNOWN
                used >= 1 -> ServiceStatus.OVERDUE
                used >= 0.9 -> ServiceStatus.SOON
                else -> ServiceStatus.OK
            }
            ServiceState(item, status, used?.coerceAtLeast(0.0), kmLeft, daysLeft, last)
        }.sortedWith(compareByDescending<ServiceState> { it.used ?: -1.0 })

    /** Mileage now, guessed from the recent pace: the last reading may be weeks old. */
    fun latestOdometer(entries: List<OdometerEntry>): OdometerEntry? = entries.maxWithOrNull(compareBy({ it.at }, { it.km }))
}
