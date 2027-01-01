package app.perdolet.data

import app.perdolet.Bridge
import app.perdolet.core.PerdoJson
import app.perdolet.done
import app.perdolet.text
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer

@Serializable
data class RecordRow(
    val id: String, val vehicleId: String, val type: String, val data: String, val updatedAt: Long,
    val deleted: Boolean = false, val dirty: Boolean = true, val author: String? = null,
)

/** Everything is in memory for reading; every change is also written to the browser's database. */
class RecordDao(loaded: List<RecordRow>) {
    private val rows = loaded.associateByTo(HashMap()) { it.id }
    private val version = MutableStateFlow(0)
    private val list = ListSerializer(RecordRow.serializer())
    private val demo = { r: RecordRow -> r.vehicleId == "demo" || r.id == "demo" }

    private fun <T> watch(read: () -> T): Flow<T> = version.map { read() }.distinctUntilChanged()
    private fun find(type: String, vehicleId: String) = rows.values.filter { it.type == type && !it.deleted && (vehicleId.isEmpty() || it.vehicleId == vehicleId) }

    fun observe(type: String, vehicleId: String): Flow<List<RecordRow>> = watch { find(type, vehicleId) }
    suspend fun list(type: String, vehicleId: String): List<RecordRow> = rows.values.filter { it.type == type && !it.deleted && it.vehicleId == vehicleId }
    suspend fun get(id: String): RecordRow? = rows[id]?.takeIf { !it.deleted }
    suspend fun getAny(id: String): RecordRow? = rows[id]
    suspend fun chunkIds(tripId: String): List<String> = rows.values.filter { it.type == "trip_chunk" && it.id.startsWith("$tripId:") }.map { it.id }

    suspend fun upsert(rows: List<RecordRow>) {
        if (rows.isEmpty()) return
        rows.forEach { this.rows[it.id] = it }
        version.value++
        Bridge.putRows(PerdoJson.encodeToString(list, rows)).done()
    }

    suspend fun dirtyIds(): List<String> = rows.values.filter { it.dirty && !demo(it) }.sortedBy { it.updatedAt }.take(500).map { it.id }
    fun observeDirtyCount(): Flow<Int> = watch { rows.values.count { it.dirty && !demo(it) } }
    suspend fun markClean(id: String, updatedAt: Long) { rows[id]?.takeIf { it.updatedAt == updatedAt }?.let { upsert(listOf(it.copy(dirty = false))) } }
    suspend fun markAllDirty() = upsert(rows.values.filter { !demo(it) }.map { it.copy(dirty = true) })

    suspend fun deleteDemo() {
        val ids = rows.values.filter(demo).map { it.id }
        ids.forEach { rows.remove(it) }
        version.value++
        Bridge.removeRows(PerdoJson.encodeToString(ListSerializer(String.serializer()), ids)).done()
    }

    /** Newer of the two wins; an edit made here while the request was travelling is kept. */
    suspend fun applyRemote(rows: List<RecordRow>) = upsert(rows.filter { r -> this.rows[r.id].let { mine -> mine == null || !mine.dirty || mine.updatedAt <= r.updatedAt } })

    companion object { suspend fun load() = RecordDao(PerdoJson.decodeFromString(ListSerializer(RecordRow.serializer()), Bridge.rows().text())) }
}

class Db(private val dao: RecordDao) { fun records() = dao }
