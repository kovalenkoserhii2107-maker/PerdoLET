package app.perdolet.core

import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class CoreTest {
    private val profile = Profile.builtIn
    private fun decode(command: String, bytes: IntArray) =
        profile.command(command).let { c -> c.signals.flatMap { it.decode(bytes, c.echo) }.toMap() }

    /** A reply captured from a real Outlander PHEV battery unit. */
    private val real = """
        762 10 37 61 01 82 83 0F 8B
        762 21 24 0F 88 03 0C 6E 52
        762 22 03 4D 1C 01 99 00 00
        762 23 00 00 00 01 00 01 30
        762 24 0F 0F 01 54 00 CC 9C
        762 25 FE 00 03 0F 88 86 8B
        762 26 64 00 00 00 00 00 00
        762 27 00 00 0F 8A 00 02 00
    """.trimIndent().replace("\n", "\r")

    @Test fun realBatteryReply() {
        val bytes = (Elm327.parse(real, "762", "2101") as ObdReply.Data).bytes
        assertEquals(0x37, bytes.size)
        val v = decode("battery", bytes)
        assertEquals(60.0, v.getValue("hv_soc"), 0.01)
        assertEquals(34.0, v.getValue("hv_capacity_ah"), 0.01)
        assertEquals(20.4, v.getValue("hv_remaining_ah"), 0.01) // 60% of 34: the formulas agree with each other
        assertEquals(318.2, v.getValue("hv_voltage"), 0.01)     // 80 cells of 3.978 V
        assertEquals(3.979, v.getValue("cell_max"), 0.0001)
        assertEquals(3.976, v.getValue("cell_min"), 0.0001)
        assertEquals(3.0, v.getValue("cell_spread_mv"), 0.0)
        assertEquals(3.978, v.getValue("cell_avg"), 0.0001)
        assertEquals(1.5, v.getValue("cell_resistance_max"), 0.001)
        assertEquals(63.5, v.getValue("hv_max_output_kw"), 0.001)
        assertEquals(bytes.toList(), (Elm327.parse(real.replace(" ", ""), "762", "2101") as ObdReply.Data).bytes.toList())
    }

    @Test fun otherKnownReplies() {
        fun one(raw: String, rx: String, cmd: String) = decode(cmd, (Elm327.parse(raw, rx, profile.command(cmd).request) as ObdReply.Data).bytes)
        assertEquals(1726.0, one("7E8 04 41 0C 1A F8", "7E8", "rpm").getValue("rpm"), 0.01)
        assertEquals(84.0, one("7E803410 57C".replace(" ", ""), "7E8", "coolant").getValue("coolant"), 0.01)
        val front = one("756 10 0C 61 02 00 00 5B D8\r756 21 01 40 00 00 62 5C 00", "756", "front")
        assertEquals(3512.0, front.getValue("front_motor_rpm"), 0.0)
        assertEquals(58.0, front.getValue("front_motor_coil"), 0.0)
        val gear = one("7EA 06 61 24 00 00 00 13", "7EA", "gear")
        assertEquals(1.0, gear.getValue("selector_d"), 0.0); assertEquals(3.0, gear.getValue("regen_level"), 0.0)
    }

    @Test fun adapterTroubleIsNotData() {
        assertEquals(ObdReply.Silent, Elm327.parse("NO DATA", "762", "2101"))
        assertEquals(ObdReply.Silent, Elm327.parse("7E8 03 41 0D 00", "762", "2101"))
        assertEquals(ObdReply.Refused(0x12), Elm327.parse("762 03 7F 21 12", "762", "2101"))
        assertEquals(ObdReply.Failed("CAN ERROR"), Elm327.parse("CAN ERROR", "762", "2101"))
        assertEquals(ObdReply.Incomplete, Elm327.parse(real.lines().first().substringBefore("\r"), "762", "2101"))
        val gap = real.split("\r").filterIndexed { i, _ -> i != 3 }.joinToString("\r")
        assertEquals(ObdReply.Incomplete, Elm327.parse(gap, "762", "2101"))
        // "Wait, still working" followed by the answer.
        assertTrue(Elm327.parse("7E8 03 7F 21 78\r7E8 03 61 01 05", "7E8", "2101") is ObdReply.Data)
    }

    @Test fun codesInEveryDialect() {
        assertEquals("U0141", TroubleCodes.name(0xC1, 0x41)); assertEquals("P0A7F", TroubleCodes.name(0x0A, 0x7F))
        assertEquals("C1234", TroubleCodes.name(0x52, 0x34)); assertEquals("B2206", TroubleCodes.name(0xA2, 0x06))
        assertEquals(listOf("P0420"), TroubleCodes.generic(intArrayOf(0x43, 1, 0x04, 0x20, 0, 0), "engine", "stored").map { it.code })
        assertEquals(listOf("active", "stored"), TroubleCodes.kwp(intArrayOf(0x58, 2, 0x92, 0x03, 0x60, 0xC1, 0x41, 0x20), "body").map { it.state })
        assertEquals("C1234-16", TroubleCodes.uds(intArrayOf(0x59, 2, 0xFF, 0x52, 0x34, 0x16, 0x09), "brakes").single().code)
        assertEquals(1, TroubleCodes.merge(listOf(Dtc("P0420", "engine", "pending"), Dtc("P0420", "engine", "stored"))).size)
    }

    private fun check(kind: CheckKind, sim: CarSimulator): CheckResult = runBlocking {
        val elm = Elm327(sim); elm.initialize(); Diagnostics(elm, profile).run(kind, 40.0, 148_000.0)
    }

    @Test fun fullCheckOfSimulatedCar() {
        val r = check(CheckKind.FULL, CarSimulator(profile))
        assertEquals("JA4DEM00000000000", r.vin)
        assertEquals(80, r.scan.cells.size)
        assertEquals(81.0, r.scan.reading("hv_soh")!!.value, 0.01)
        assertEquals(148_320.0, r.scan.odometerKm!!, 0.0)
        assertEquals(listOf("U0141"), r.scan.dtcs.map { it.code })
        assertEquals(Level.WATCH, r.scan.reading("tyre_rear_right")!!.level)
        assertEquals(Level.OK, r.scan.systems.first { it.system == CarSystem.ENGINE }.level)
        assertEquals(CarSystem.entries.size, r.scan.systems.size)
        assertTrue("score ${r.scan.score}", r.scan.score in 60..95)
        assertEquals(r.scan, PerdoJson.decodeFromString<Scan>(PerdoJson.encodeToString(Scan.serializer(), r.scan)))
        assertTrue(r.raw.any { it.q == "2102" && it.h == "761" })
    }

    @Test fun everyKindWorksAndUnverifiedIsNotJudged() {
        for (k in CheckKind.entries) check(k, CarSimulator(profile)).scan.readings.filter { !it.verified }.forEach { assertEquals(Level.INFO, it.level) }
        val battery = check(CheckKind.BATTERY, CarSimulator(profile)).scan
        assertTrue(battery.score == null && battery.cells.size == 80 && battery.dtcs.isEmpty())
    }

    @Test fun cheapAdapters() {
        val slow = check(CheckKind.QUICK, CarSimulator(profile, losesFrames = true)).scan
        assertEquals("recovers by slowing the car down", 80, slow.cells.size)
        for (sim in listOf(CarSimulator(profile, noFlowControl = true), CarSimulator(profile, liesAboutFlowControl = true))) {
            val byHand = check(CheckKind.QUICK, sim).scan
            assertEquals("asks for the rest by hand", 80, byHand.cells.size)
            assertEquals(listOf("U0141"), byHand.dtcs.map { it.code })
        }
        val none = check(CheckKind.QUICK, CarSimulator(profile, noFlowControl = true, noRawFrames = true)).scan
        assertTrue(none.cells.isEmpty() && none.reading("hv_soh") == null && none.adapter.contains("no flow control"))
        assertNotNull(none.reading("coolant"))
    }

    @Test fun accidentsOnTheWay() {
        val clean = check(CheckKind.QUICK, CarSimulator(profile)).scan
        for (sim in listOf(CarSimulator(profile, restartsAfter = 30), CarSimulator(profile, silentEvery = 7), CarSimulator(profile, silentEvery = 2))) {
            val s = check(CheckKind.QUICK, sim).scan
            assertEquals(clean.readings.map { it.id }.toSet(), s.readings.map { it.id }.toSet())
            assertEquals(80, s.cells.size)
            assertEquals(clean.dtcs, s.dtcs)
        }
    }

    /** 608 and 7BC are messages of the car itself: nothing may ever be sent under their numbers. */
    @Test fun searchKeepsAwayFromLiveMessages() {
        val sim = CarSimulator(profile)
        check(CheckKind.FULL, sim)
        val searched = sim.sent.filter { it.second == "3E00" }.map { it.first }
        assertTrue(searched.size > 150)
        assertTrue(searched.none { it in listOf("608", "7BC", "668", "75A") || profile.ecus.any { e -> e.rx == it } })
    }

    /** What may go out to the car during a check: reading, a session and "I am here", nothing else. */
    @Test fun checksOnlyRead() {
        for (k in CheckKind.entries) {
            val sim = CarSimulator(profile, noFlowControl = k == CheckKind.FULL)
            check(k, sim)
            assertEquals(emptySet<String>(), sim.sent.map { it.second.take(2) }.toSet() - setOf("01", "03", "07", "09", "0A", "10", "18", "19", "21", "3E"))
        }
    }

    @Test fun lateAnswerIsNotTakenForThisOne() {
        assertEquals(ObdReply.Silent, Elm327.parse("762 06 61 01 82 83 0F 8B", "762", "2102"))
        assertEquals(ObdReply.Silent, Elm327.parse("7E8 03 41 0D 00", "7E8", "010C"))
        assertEquals(ObdReply.Pending, Elm327.parse("7E8 03 7F 21 78", "7E8", "2101"))
        assertEquals(ObdReply.Incomplete, Elm327.parse("762 10 A2 61 02 0F 8B 0F 8B\rBUFFER FULL", "762", "2102"))
    }

    /** An adapter that does not confirm the address must not be given the request. */
    @Test fun nothingIsSentToAnUnconfirmedAddress() = runBlocking {
        val sim = CarSimulator(profile)
        val deaf = object : ObdTransport by sim {
            override suspend fun exchange(command: String, timeoutMs: Long) = if (command == "ATSH7E2") "?" else sim.exchange(command, timeoutMs)
        }
        val elm = Elm327(deaf).also { it.initialize() }
        assertTrue(elm.request("761", "762", "2101") is ObdReply.Data)
        val before = sim.sent.size
        assertTrue(elm.request("7E2", "7EA", "04") is ObdReply.Failed)
        assertEquals(before, sim.sent.size)
    }

    @Test fun refusesWhenAsleepOrMoving() {
        assertThrows(CarAsleep::class.java) { check(CheckKind.QUICK, CarSimulator(profile, asleep = true)) }
        assertThrows(CarMoving::class.java) { check(CheckKind.QUICK, CarSimulator(profile).apply { values["speed"] = 12.0 }) }
        val running = CarSimulator(profile).apply { values["rpm"] = 1200.0 }
        assertThrows(CarMoving::class.java) { runBlocking { Diagnostics(Elm327(running).also { it.initialize() }, profile).clearCodes(setOf("phev")) } }
        assertFalse(running.codes.isEmpty())
    }

    @Test fun clearingCodes() = runBlocking {
        val sim = CarSimulator(profile)
        sim.codes["body"] = mutableListOf(Triple(0x92, 0x03, 0x60))
        val elm = Elm327(sim).also { it.initialize() }
        assertEquals(setOf("phev", "body"), Diagnostics(elm, profile).clearCodes(setOf("phev", "body")))
        assertTrue(sim.codes.isEmpty())
    }

    @Test fun profileRefusesAnythingButReading() {
        val evil = """{"version":2,"ecus":[{"id":"a","tx":"761","rx":"762"}],"commands":[{"id":"x","ecu":"a","request":"3101FF","signals":[]}]}"""
        assertThrows(IllegalArgumentException::class.java) { Profile.parse(evil) }
    }

    @Test fun milesAreRecognised() {
        assertEquals(98_000.0, Diagnostics.odometerKm(98_000.0, null)!!, 0.0)
        assertEquals(157_716.0, Diagnostics.odometerKm(98_000.0, 157_000.0)!!, 1.0)
        assertEquals(157_500.0, Diagnostics.odometerKm(157_500.0, 157_000.0)!!, 0.0)
    }

    @Test fun serviceCountdown() {
        val now = 1_800_000_000_000
        val day = 86_400_000L
        val items = listOf(ServiceItem("engine_oil", intervalKm = 15000, intervalMonths = 12), ServiceItem("brake_fluid", intervalMonths = 24), ServiceItem("x", intervalKm = 1, enabled = false))
        fun oil(km: Double, days: Long) = Maintenance.status(items, listOf(ServiceRecord(now - days * day, km, listOf("engine_oil"))), 150_000.0, now).first { it.item.key == "engine_oil" }
        assertEquals(ServiceStatus.OK, oil(145_000.0, 30).status)
        assertEquals(10_000.0, oil(145_000.0, 30).kmLeft!!, 0.0)
        assertEquals(ServiceStatus.SOON, oil(136_200.0, 30).status)
        assertEquals("time runs out first", ServiceStatus.OVERDUE, oil(149_000.0, 400).status)
        assertEquals(2, Maintenance.status(items, emptyList(), null, now).count { it.status == ServiceStatus.UNKNOWN })
    }

    @Test fun driveOnSimulator() = runBlocking {
        var t = 0L
        val clock = { t }
        val sim = CarSimulator(profile, driving = true, clock = clock)
        val elm = Elm327(sim, clock).also { it.initialize() }
        val reader = LiveReader(elm, profile, clock)
        val rec = DriveRecorder(DriveKind.FREE, 0)
        repeat(900) { rec.add(reader.next()); t += 1000 }
        val trip = rec.finish(t)
        assertTrue("distance ${trip.distanceKm}", trip.distanceKm in 3.0..12.0)
        assertTrue("ev ${trip.evSharePercent}", trip.evSharePercent!! in 20.0..95.0)
        assertTrue(trip.batteryKwh!! in 1.0..3.0 && trip.fuelLiters!! > 0)
        assertEquals(listOf(600, 300), rec.chunks("x").map { it.rows.size })
        assertEquals("all_good", trip.findings.first().key)
    }

    @Test fun lostContactDoesNotInventDistance() {
        val rec = DriveRecorder(DriveKind.FREE, 0)
        rec.add(Sample(0.0, mapOf("speed" to 100.0))); rec.add(Sample(600.0, mapOf("speed" to 100.0)))
        assertEquals(0.0, rec.distanceKm, 0.0)
    }

    @Test fun adapterVerdicts() {
        fun test(sim: CarSimulator) = runBlocking { AdapterTest(Elm327(sim), profile).run().verdict }
        assertEquals(AdapterVerdict.GOOD, test(CarSimulator(profile)))
        assertEquals(AdapterVerdict.GOOD, test(CarSimulator(profile, losesFrames = true)))
        assertEquals(AdapterVerdict.SHORT_ONLY, test(CarSimulator(profile, noFlowControl = true, noRawFrames = true)))
        assertEquals(AdapterVerdict.GOOD, test(CarSimulator(profile, noFlowControl = true)))
        val noBattery = Profile(1, profile.ecus.map { if (it.id == "battery") it.copy(tx = "701", rx = "702") else it }, profile.commands)
        assertEquals(AdapterVerdict.NO_BATTERY, runBlocking { AdapterTest(Elm327(CarSimulator(profile)), noBattery).run().verdict })
        assertEquals(AdapterVerdict.NO_CAR, test(CarSimulator(profile, asleep = true)))
    }

    @Test fun standardCodeTexts() {
        assertTrue(StandardCodes.describe("P0420")!!.contains("Catalyst"))
        assertNull(StandardCodes.describe("U0141"))
    }

    @Test fun cellsThatStandOut() {
        fun pack(vararg odd: Pair<Int, Int>) = Assessment.cells(List(80) { i -> 3.950 + (i % 3 - 1) * 0.002 + (odd.toMap()[i] ?: 0) / 1000.0 })
        pack().let { assertEquals(Level.OK, it.level); assertEquals(4, it.gapMv); assertTrue(it.levels.all { l -> l == Level.OK }) }
        // Uneven inside the normal gap is still normal: no cell is accused.
        assertTrue(pack(60 to -14).let { it.level == Level.OK && it.low.isEmpty() })
        pack(60 to -21).let { assertEquals(Level.WATCH, it.level); assertEquals(listOf(60), it.low); assertEquals(Level.WATCH, it.levels[60]) }
        pack(60 to -50, 12 to -15).let { assertEquals(Level.BAD, it.level); assertEquals(listOf(60, 12), it.low); assertEquals(Level.BAD, it.levels[60]); assertEquals(Level.WATCH, it.levels[12]) }
        pack(5 to 30).let { assertEquals(listOf(5), it.high); assertTrue(it.low.isEmpty()) }
    }
}
