package app.perdolet.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** Every kind of record lives in one table as JSON, the same shape the cloud keeps. */
@Entity(tableName = "records", indices = [Index("vehicleId", "type"), Index("dirty")])
data class RecordRow(
    @PrimaryKey val id: String,
    val vehicleId: String,
    val type: String,
    val data: String,
    val updatedAt: Long,
    val deleted: Boolean = false,
    /** Changed on this phone and not yet in the cloud. */
    val dirty: Boolean = true,
    val author: String? = null,
)

@Dao
interface RecordDao {
    @Query("SELECT * FROM records WHERE type = :type AND deleted = 0 AND (:vehicleId = '' OR vehicleId = :vehicleId)")
    fun observe(type: String, vehicleId: String): Flow<List<RecordRow>>

    @Query("SELECT * FROM records WHERE type = :type AND deleted = 0 AND vehicleId = :vehicleId")
    suspend fun list(type: String, vehicleId: String): List<RecordRow>

    @Query("SELECT * FROM records WHERE id = :id AND deleted = 0")
    suspend fun get(id: String): RecordRow?

    @Query("SELECT * FROM records WHERE id = :id")
    suspend fun getAny(id: String): RecordRow?

    @Query("SELECT id FROM records WHERE type = 'trip_chunk' AND id LIKE :tripId || ':%'")
    suspend fun chunkIds(tripId: String): List<String>

    @Upsert suspend fun upsert(rows: List<RecordRow>)

    @Query("SELECT id FROM records WHERE dirty = 1 AND vehicleId != 'demo' AND id != 'demo' ORDER BY updatedAt LIMIT 500")
    suspend fun dirtyIds(): List<String>

    @Query("SELECT COUNT(*) FROM records WHERE dirty = 1 AND vehicleId != 'demo' AND id != 'demo'")
    fun observeDirtyCount(): Flow<Int>

    @Query("UPDATE records SET dirty = 0 WHERE id = :id AND updatedAt = :updatedAt")
    suspend fun markClean(id: String, updatedAt: Long)

    @Query("UPDATE records SET dirty = 1 WHERE vehicleId != 'demo' AND id != 'demo'")
    suspend fun markAllDirty()

    @Query("DELETE FROM records WHERE vehicleId = 'demo' OR id = 'demo'")
    suspend fun deleteDemo()

    /** Newer of the two wins; an edit made here while the request was travelling is kept. */
    @Transaction
    suspend fun applyRemote(rows: List<RecordRow>) {
        upsert(rows.filter { r -> getAny(r.id).let { mine -> mine == null || !mine.dirty || mine.updatedAt <= r.updatedAt } })
    }
}

@Database(entities = [RecordRow::class], version = 1, exportSchema = false)
abstract class Db : RoomDatabase() {
    abstract fun records(): RecordDao

    companion object {
        fun open(context: Context): Db = Room.databaseBuilder(context, Db::class.java, "garage.db").build()
    }
}
