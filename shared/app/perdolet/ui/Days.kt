package app.perdolet.ui

/** Calendar arithmetic that needs only the clock offset of the phone. */
const val DAY_MS = 86_400_000L

fun localDay(at: Long): Long = (at + zoneOffsetMs(at)).floorDiv(DAY_MS)
fun noon(day: Long): Long { val t = day * DAY_MS + DAY_MS / 2; return t - zoneOffsetMs(t) }

/** Months counted from year 0, so the month before January is simply one less. */
fun monthIndex(at: Long): Int {
    val z = localDay(at) + 719_468
    val era = z.floorDiv(146_097L)
    val doe = z - era * 146_097
    val yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
    val mp = (5 * (doe - (365 * yoe + yoe / 4 - yoe / 100)) + 2) / 153
    val month = if (mp < 10) mp + 3 else mp - 9
    return ((yoe + era * 400 + if (month <= 2) 1 else 0) * 12 + month - 1).toInt()
}

/** The middle of a month: enough to print its name. */
fun midMonth(index: Int): Long {
    val year = index.floorDiv(12); val month = index.mod(12) + 1
    val y = (if (month <= 2) year - 1 else year).toLong()
    val era = y.floorDiv(400L)
    val yoe = y - era * 400
    val doy = (153 * (if (month > 2) month - 3 else month + 9) + 2) / 5 + 14
    return noon(era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468)
}

private val PLACE = Regex("%(?:(\\d)\\$)?([sd%])")

/** %s and %d take the next value, %2$s takes the second one, %% is a percent sign. */
fun fill(text: String, args: Array<out Any>): String {
    var next = 0
    return PLACE.replace(text) { m -> if (m.groupValues[2] == "%") "%" else args[m.groupValues[1].toIntOrNull()?.minus(1) ?: next++].toString() }
}
