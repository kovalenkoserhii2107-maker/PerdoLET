package app.perdolet.data

import app.perdolet.core.IOException
import app.perdolet.core.nowMs
import app.perdolet.core.PerdoJson
import app.perdolet.core.Profile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Where a corrected car profile from the cloud is kept. */
class ProfileStore(val read: () -> String?, val write: (String) -> Unit)

enum class SyncState { OFF, IDLE, RUNNING, OFFLINE, REMOVED }

class Sync(
    private val dao: RecordDao, private val settings: Settings, private val cloud: Cloud, private val photos: Photos,
    private val profiles: ProfileStore, private val scope: CoroutineScope,
) {
    private val lock = Mutex()
    private val mutable = MutableStateFlow(if (settings.now.joined) SyncState.IDLE else SyncState.OFF)
    val state = mutable.asStateFlow()
    private var pending: Job? = null

    /** Waits a moment so a burst of edits goes up together. */
    fun soon() {
        if (!settings.now.joined) return
        pending?.cancel()
        pending = scope.launch { delay(1500); run() }
    }

    suspend fun join(code: String, deviceName: String) {
        val r = cloud.join(code, deviceName)
        settings.token = r.token
        settings.cursor = 0
        // What was written on this phone before joining belongs in the garage too.
        dao.markAllDirty()
        settings.update { it.copy(garageId = r.garageId, garageName = r.garageName) }
        mutable.value = SyncState.IDLE
        run()
    }

    suspend fun leave() {
        runCatching { cloud.removeDevice(cloud.garage().thisDevice) }
        forget(SyncState.OFF)
    }

    private fun forget(s: SyncState) {
        settings.token = null
        settings.update { it.copy(garageId = "", garageName = "") }
        mutable.value = s
    }

    /** True when everything on the phone is in the cloud and the other way round. */
    suspend fun run(): Boolean = lock.withLock {
        if (!settings.now.joined) return false
        mutable.value = SyncState.RUNNING
        try {
            photos.uploadPending(cloud)
            do {
                val batch = nextBatch()
                val r = cloud.sync(SyncRequest(settings.cursor, batch.map {
                    Change(it.id, it.vehicleId, it.type, PerdoJson.parseToJsonElement(it.data), it.updatedAt, it.deleted)
                }))
                batch.forEach { dao.markClean(it.id, it.updatedAt) }
                dao.applyRemote(r.changes.map { RecordRow(it.id, it.vehicleId, it.type, it.data.toString(), it.updatedAt, it.deleted, dirty = false, author = it.author) })
                settings.cursor = r.cursor
            } while (r.hasMore || batch.isNotEmpty())
            settings.update { it.copy(lastSync = nowMs()) }
            runCatching { refreshProfile() }
            mutable.value = SyncState.IDLE
            true
        } catch (e: CloudError) {
            if (e.status == 401) forget(SyncState.REMOVED) else mutable.value = SyncState.OFFLINE
            false
        } catch (e: IOException) {
            mutable.value = SyncState.OFFLINE
            false
        }
    }

    private suspend fun nextBatch(): List<RecordRow> {
        val out = ArrayList<RecordRow>()
        var size = 0
        for (id in dao.dirtyIds()) {
            val r = dao.getAny(id) ?: continue
            val n = r.data.length * 2
            if (n > 1_800_000) { dao.markClean(r.id, r.updatedAt); continue } // the server would refuse it
            if (out.isNotEmpty() && size + n > 1_200_000) break
            out += r; size += n
        }
        return out
    }

    private suspend fun refreshProfile() {
        val text = cloud.profile() ?: return
        if (Profile.parse(text).version > Profile.builtIn.version) profiles.write(text)
    }

    fun profile(): Profile = runCatching { Profile.parse(profiles.read()!!) }.getOrNull()
        ?.takeIf { it.version > Profile.builtIn.version } ?: Profile.builtIn
}
