package app.perdolet

import androidx.test.core.app.ApplicationProvider
import app.perdolet.core.*
import app.perdolet.data.*
import app.perdolet.link.TcpTransport
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/** A whole check through a real socket: replies arrive in pieces, one of them never does. */
class AdapterOverTcp {
    @Test fun checkOverTcp() = runBlocking {
        val server = ServerSocket(0)
        val car = CarSimulator(Profile.builtIn)
        var swallowed = false
        thread(isDaemon = true) {
            val s = server.accept(); val out = s.getOutputStream(); val line = StringBuilder()
            while (true) {
                val c = s.getInputStream().read(); if (c < 0) break
                if (c != 13) { line.append(c.toChar()); continue }
                val q = line.toString(); line.clear()
                if (q == "2101" && !swallowed) { swallowed = true; continue }
                val reply = runBlocking { car.exchange(q, 0) } + "\r\r>"
                reply.chunked(40).forEach { out.write(it.toByteArray()); out.flush(); if (reply.length > 200) Thread.sleep(1) }
            }
        }
        val elm = Elm327(TcpTransport(Socket("127.0.0.1", server.localPort)))
        assertEquals("ELM327 v1.5", elm.initialize().name)
        val scan = Diagnostics(elm, Profile.builtIn).run(CheckKind.QUICK, 40.0, null).scan
        assertTrue(swallowed)
        assertEquals("one lost reply does not end the check", 80, scan.cells.size)
        assertEquals(listOf("U0141"), scan.dtcs.map { it.code })
        elm.close()
    }
}

/** Runs against a local copy of the server: SERVER=http://localhost:8799 and CODE=<unused join code>. */
@RunWith(RobolectricTestRunner::class)
class AppWithServer {
    private val app: App get() = ApplicationProvider.getApplicationContext()

    @Test fun twoPhones() = runBlocking {
        val base = System.getenv("SERVER"); assumeTrue(base != null)
        val scope = app.scope
        val settings = app.settings
        val cloud = Cloud(settings, base!!)
        val sync = Sync(app.db.records(), settings, cloud, app.photos, File(app.filesDir, "p.json"), scope)
        val car = app.garage.createVehicle(Vehicle("Моя машина", odometerKm = 150_000.0, odometerAt = 1))
        settings.update { it.copy(vehicleId = car) }
        val sim = Elm327(CarSimulator(Profile.builtIn)).also { it.initialize() }
        val scan = app.garage.saveCheck(Diagnostics(sim, Profile.builtIn).run(CheckKind.FULL, 40.0, 150_000.0))
        assertEquals("bad_code", runCatching { sync.join("ZZZZZZZZ", "x") }.exceptionOrNull().let { (it as CloudError).code })
        sync.join(System.getenv("CODE")!!, "Phone A")
        assertEquals(SyncState.IDLE, sync.state.value)
        assertEquals(0, app.db.records().observeDirtyCount().first())
        val invite = cloud.code("device").code
        assertEquals(1, cloud.garage().devices.size)

        // The second phone is a fresh install.
        withContext(Dispatchers.IO) { app.db.clearAllTables() }
        sync.join(invite, "Phone B")
        assertEquals(car, app.db.records().observe("vehicle", "").first().single().id)
        assertEquals("Phone A", app.db.records().get(scan)!!.author)
        val data = app.garage.data.first { it.scans.isNotEmpty() && it.serviceItems.size == 18 }
        assertEquals(80, data.scans.single().value.cells.size)
        assertEquals("U0141", data.openFaults.single().value.code)
        assertTrue(app.garage.get<ScanRaw>(Kind.SCAN_RAW, "$scan:raw")!!.value.log.size > 300)
        app.garage.deleteCheck(scan)
        assertTrue(sync.run())
        assertEquals(2, cloud.garage().devices.size)
        assertNull(cloud.release())

        // Removed from the other phone: this one keeps its data and says so.
        cloud.removeDevice(cloud.garage().thisDevice)
        assertFalse(sync.run())
        assertEquals(SyncState.REMOVED, sync.state.value)
        assertEquals(1, app.garage.data.value.vehicles.size)
    }
}
