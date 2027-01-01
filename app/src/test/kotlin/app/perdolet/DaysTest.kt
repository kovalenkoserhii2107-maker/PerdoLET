package app.perdolet

import app.perdolet.ui.*
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.util.TimeZone

/** The shared calendar must agree with the one in Java, clock changes included. */
class DaysTest {
    @Test fun sameAsJava() {
        val before = TimeZone.getDefault()
        try {
            for (name in listOf("Europe/Kyiv", "America/New_York", "Pacific/Auckland", "UTC")) {
                TimeZone.setDefault(TimeZone.getTimeZone(name))
                val zone = ZoneId.of(name)
                var day = LocalDate.of(1999, 12, 1)
                while (day.year < 2045) {
                    for (hour in listOf(0, 12, 23)) {
                        val at = day.atTime(hour, 30).atZone(zone).toInstant().toEpochMilli()
                        assertEquals(day.toEpochDay(), localDay(at))
                        assertEquals(day.year * 12 + day.monthValue - 1, monthIndex(at))
                    }
                    assertEquals(day.atTime(12, 0).atZone(zone).toInstant().toEpochMilli(), noon(day.toEpochDay()))
                    day = day.plusDays(1)
                }
                for (m in 2000 * 12..2040 * 12) assertEquals(YearMonth.of(m / 12, m % 12 + 1), YearMonth.from(Instant.ofEpochMilli(midMonth(m)).atZone(zone)))
            }
        } finally { TimeZone.setDefault(before) }
    }

    @Test fun placeholders() {
        assertEquals("1 из 2 и 50%", fill("%1\$s из %2\$s и 50%%", arrayOf("1", 2)))
        assertEquals("b, a", fill("%2\$s, %1\$s", arrayOf("a", "b")))
        assertEquals("3 ч 4 мин", fill("%d ч %d мин", arrayOf(3, 4)))
    }
}
