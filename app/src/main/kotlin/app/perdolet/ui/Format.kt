package app.perdolet.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import app.perdolet.core.ServiceState
import app.perdolet.core.ServiceStatus
import app.perdolet.data.Lang
import app.perdolet.data.Prefs
import java.text.DateFormat
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong

val LocalPrefs = staticCompositionLocalOf { Prefs() }

@Composable fun units() = Units(LocalPrefs.current)

/** Everything inside is kilometres and bar; this turns it into what the owner reads and types. */
class Units(private val prefs: Prefs) {
    private val lang = prefs.lang
    private val locale: Locale = Locale.forLanguageTag(when (lang) { Lang.RU -> "ru-UA"; Lang.UK -> "uk-UA"; Lang.EN -> "en-GB" })
    private val perUnit = if (prefs.miles) 1.609344 else 1.0
    val distanceUnit = (if (prefs.miles) S.mi else S.km).of(lang)
    val speedUnit = (if (prefs.miles) S.mph else S.kmh).of(lang)

    fun number(v: Double, digits: Int = 0): String = NumberFormat.getNumberInstance(locale).apply { minimumFractionDigits = 0; maximumFractionDigits = digits }.format(if (abs(v) < 1e-9) 0.0 else v)
    fun distance(km: Double, digits: Int = 0) = "${number(km / perUnit, digits)} $distanceUnit"
    fun speed(kmh: Double) = number(kmh / perUnit)
    fun fromKm(km: Double) = km / perUnit
    fun toKm(shown: Double) = shown * perUnit
    fun kmText(km: Double?) = km?.let { (it / perUnit).roundToLong().toString() }.orEmpty()

    fun money(v: Double, currency: String) = "${number(v, if (v == Math.floor(v)) 0 else 2)} ${SIGNS[currency] ?: currency}"

    fun reading(id: String, v: Double, unit: String): String {
        if (id == "mil") return (if (v > 0) T("горит", "світиться", "on") else T("не горит", "не світиться", "off")).of(lang)
        if (unit == "km") return distance(v)
        if (unit == "km/h") return "${speed(v)} $speedUnit"
        val u = UNITS[unit]?.of(lang) ?: unit
        return if (u.isEmpty()) number(v, Labels.reading(id).digits) else "${number(v, Labels.reading(id).digits)} $u"
    }

    fun date(at: Long): String {
        val d = Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()).toLocalDate()
        return when (d) {
            LocalDate.now() -> S.today.of(lang)
            LocalDate.now().minusDays(1) -> S.yesterday.of(lang)
            else -> DateFormat.getDateInstance(DateFormat.MEDIUM, locale).format(Date(at))
        }
    }
    fun dateTime(at: Long) = "${date(at)}, ${DateFormat.getTimeInstance(DateFormat.SHORT, locale).format(Date(at))}"
    fun month(at: Long): String = java.time.format.DateTimeFormatter.ofPattern("LLL", locale).format(Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault())).trimEnd('.')

    fun duration(seconds: Int): String { val m = (seconds / 60.0).roundToInt(); return if (m < 60) S.minN.of(lang, m) else S.hourMin.of(lang, m / 60, m % 60) }
    fun days(d: Int): String = when { d < 60 -> S.daysN.of(lang, d); d < 730 -> S.monthsN.of(lang, (d / 30.4).roundToInt()); else -> (d / 365.25).roundToInt().let { n -> S.years(n).of(lang, n) } }

    /** "Осталось 4 200 км или 3 мес." */
    fun countdown(s: ServiceState): String {
        if (s.status == ServiceStatus.UNKNOWN) return S.neverDone.of(lang)
        val over = s.status == ServiceStatus.OVERDUE
        val parts = listOfNotNull(
            s.kmLeft?.takeIf { (it <= 0) == over }?.let { distance(abs(it)) },
            s.daysLeft?.takeIf { (it <= 0) == over }?.let { days(abs(it)) },
        )
        val text = if (parts.size == 2) S.orLeft.of(lang, parts[0], parts[1]) else parts.firstOrNull() ?: distance(0.0)
        return (if (over) S.overKm else S.leftKm).of(lang, text)
    }
    fun every(km: Int?, months: Int?): String? {
        val parts = listOfNotNull(km?.let { distance(it.toDouble()) }, months?.let { if (it >= 24 && it % 12 == 0) (it / 12).let { n -> S.years(n).of(lang, n) } else S.monthsN.of(lang, it) })
        return when (parts.size) { 0 -> null; 1 -> S.every.of(lang, parts[0]); else -> S.every.of(lang, S.orLeft.of(lang, parts[0], parts[1])) }
    }

    companion object {
        val SIGNS = linkedMapOf("UAH" to "₴", "USD" to "$", "EUR" to "€", "PLN" to "zł")
        private val UNITS = mapOf(
            "V" to T("В", "В", "V"), "A" to T("А", "А", "A"), "Ah" to T("Ач", "А·год", "Ah"), "kW" to T("кВт", "кВт", "kW"), "mV" to T("мВ", "мВ", "mV"), "mΩ" to T("мОм", "мОм", "mΩ"),
            "rpm" to T("об/мин", "об/хв", "rpm"), "bar" to T("бар", "бар", "bar"), "kPa" to T("кПа", "кПа", "kPa"), "g/s" to T("г/с", "г/с", "g/s"), "" to T("", "", ""),
        )
        /** Accepts both "1 234,5" and "1234.5". */
        fun parse(text: String): Double? = text.replace(" ", "").replace("\u00A0", "").replace(',', '.').toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 }
    }
}
