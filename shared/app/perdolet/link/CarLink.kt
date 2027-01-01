package app.perdolet.link

import app.perdolet.core.*
import app.perdolet.data.Garage
import app.perdolet.data.Kind
import app.perdolet.data.Settings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import app.perdolet.core.IOException

sealed interface JobState {
    data object Idle : JobState
    data object Connecting : JobState
    data class Checking(val kind: CheckKind, val progress: CheckProgress) : JobState
    data class CheckDone(val scanId: String) : JobState
    data class Testing(val step: Int) : JobState
    data class TestDone(val result: AdapterTestResult) : JobState
    data object Clearing : JobState
    data class Cleared(val units: Set<String>) : JobState
    data class Failed(val problem: LinkProblem) : JobState
}

data class DriveState(
    val kind: DriveKind, val startedAt: Long, val sample: Sample? = null, val seconds: Double = 0.0, val distanceKm: Double = 0.0,
    val connected: Boolean = false, val problem: LinkProblem? = null,
)

/** The only place that talks to the car, so a check and a drive never fight over the adapter. */
class CarLink(
    private val settings: Settings, private val garage: Garage, private val wifi: AdapterLink?, private val profile: () -> Profile,
    private val scope: CoroutineScope, private val demoLatencyMs: Long = 12,
) {
    private val jobState = MutableStateFlow<JobState>(JobState.Idle)
    val job = jobState.asStateFlow()
    private val driveState = MutableStateFlow<DriveState?>(null)
    val drive = driveState.asStateFlow()
    /** The last finished drive, so the screen can open its result. */
    private val finished = MutableStateFlow<String?>(null)
    val lastTrip = finished.asStateFlow()

    private var running: Job? = null
    private var driving: Job? = null
    private val stopping = MutableStateFlow(false)
    private val busy get() = running?.isActive == true || driving?.isActive == true

    private suspend fun open(driving: Boolean = false, mayAsk: Boolean = true): Elm327 {
        val s = settings.now
        val transport = if (s.demo) CarSimulator(profile(), if (driving) demoLatencyMs else demoLatencyMs * 2, driving) else (wifi ?: throw LinkException(LinkProblem.BROWSER)).open(s.host, s.port, mayAsk)
        return Elm327(transport).also { try { it.initialize() } catch (e: Exception) { it.close(); throw e } }
    }

    private var again: (suspend (Elm327) -> JobState)? = null
    val canRetry get() = again != null
    fun retry() { again?.let { launchJob(it) } }

    private fun launchJob(block: suspend (Elm327) -> JobState) {
        if (busy) return
        again = block
        jobState.value = JobState.Connecting
        running = scope.launch {
            var elm: Elm327? = null
            jobState.value = try {
                elm = open()
                block(elm)
            } catch (e: CancellationException) { jobState.value = JobState.Idle; throw e
            } catch (e: Exception) { if ((e as? LinkException)?.problem == LinkProblem.BROWSER) again = null; JobState.Failed(problemOf(e, connected = elm != null)) } finally { elm?.close(); wifi?.release() }
        }
    }

    fun check(kind: CheckKind) = launchJob { elm ->
        val data = garage.data.value
        val id = settings.now.vehicleId
        val result = Diagnostics(elm, profile()).run(kind, data.vehicle?.value?.nominalAh ?: 40.0, data.km) { jobState.value = JobState.Checking(kind, it) }
        JobState.CheckDone(garage.saveCheck(result, id))
    }

    fun testAdapter() = launchJob { elm ->
        jobState.value = JobState.Testing(0)
        JobState.TestDone(AdapterTest(elm, profile()).run { jobState.value = JobState.Testing(it) })
    }

    /** Codes are saved by a check right before, erased, then read again so the list shows the truth. */
    fun clearCodes(units: Set<String>) = launchJob { elm ->
        jobState.value = JobState.Clearing
        val d = Diagnostics(elm, profile())
        val data = garage.data.value
        val id = settings.now.vehicleId
        garage.saveCheck(d.run(CheckKind.CODES, 40.0, data.km), id)
        val done = d.clearCodes(units)
        delay(if (settings.now.demo) 300 else 2000)
        garage.saveCheck(d.run(CheckKind.CODES, 40.0, data.km), id)
        JobState.Cleared(done)
    }

    fun cancel() { running?.cancel(); running = null; jobState.value = JobState.Idle }
    fun reset() { if (running?.isActive != true) jobState.value = JobState.Idle }

    fun startDrive(kind: DriveKind): Boolean {
        if (busy) return false
        if (wifi == null && !settings.now.demo) { jobState.value = JobState.Failed(LinkProblem.BROWSER); again = null; return false }
        stopping.value = false
        finished.value = null
        val startedAt = nowMs()
        driveState.value = DriveState(kind, startedAt)
        driving = scope.launch { record(kind, startedAt) }
        return true
    }

    fun stopDrive() { stopping.value = true }

    private suspend fun record(kind: DriveKind, startedAt: Long) {
        val tripId = Garage.newId()
        val vehicleId = settings.now.vehicleId
        val recorder = DriveRecorder(kind, startedAt)
        var elm: Elm327? = null
        var lastGood = nowMs()
        var savedAt = lastGood
        suspend fun save() {
            garage.save(Kind.TRIP, recorder.finish(nowMs()), tripId, vehicleId)
            garage.saveAll(Kind.TRIP_CHUNK, recorder.chunks(tripId).map { "$tripId:${it.index}" to it }, vehicleId)
        }
        try {
            var reader: LiveReader? = null
            while (!stopping.value) {
                try {
                    if (reader == null) {
                        elm = open(driving = true, mayAsk = recorder.sampleCount == 0 && driveState.value?.problem == null).also { it.logging = false }
                        reader = LiveReader(elm, profile())
                    }
                    val s = reader.next().let { it.copy(seconds = (nowMs() - startedAt) / 1000.0) }
                    recorder.add(s)
                    lastGood = nowMs()
                    driveState.value = DriveState(kind, startedAt, s, s.seconds, recorder.distanceKm, connected = true)
                    if (settings.now.demo) delay(600)
                } catch (e: CancellationException) { throw e
                } catch (e: Exception) {
                    val problem = problemOf(e, connected = reader != null)
                    elm?.close(); elm = null; reader = null
                    driveState.value = driveState.value?.copy(connected = false, problem = problem)
                    // The ignition was switched off or the adapter never showed up: do not wait forever.
                    val patience = if (recorder.sampleCount == 0) 60_000L else 180_000L
                    if (nowMs() - lastGood > patience) stopping.value = true else delay(3000)
                }
                // If the phone dies on the way, at most a minute is lost.
                if (recorder.sampleCount > 0 && nowMs() - savedAt > 60_000) { save(); savedAt = nowMs() }
            }
        } finally {
            elm?.close()
            kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) {
                if (recorder.sampleCount > 0) { save(); finished.value = tripId }
                wifi?.release()
                again = null
                val p = driveState.value?.problem
                if (recorder.sampleCount == 0) jobState.value = if (p != null) JobState.Failed(p) else JobState.Idle
                driveState.value = null
            }
        }
    }

    private fun problemOf(e: Exception, connected: Boolean): LinkProblem = when (e) {
        is LinkException -> e.problem
        is CarAsleep -> LinkProblem.ASLEEP
        is CarMoving -> LinkProblem.MOVING
        is IOException -> if (connected) LinkProblem.LOST else LinkProblem.NO_REPLY
        else -> LinkProblem.LOST
    }
}
