package app.perdolet.data

import app.perdolet.core.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.serialization.KSerializer
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

data class Item<T>(val id: String, val value: T, val author: String?, val updatedAt: Long)

enum class Kind(val type: String, val serializer: KSerializer<*>) {
    VEHICLE("vehicle", Vehicle.serializer()), ODOMETER("odometer", OdometerEntry.serializer()),
    SERVICE_ITEM("service_item", ServiceItem.serializer()), SERVICE_RECORD("service_record", ServiceRecord.serializer()),
    EXPENSE("expense", Expense.serializer()), SCAN("scan", Scan.serializer()), SCAN_RAW("scan_raw", ScanRaw.serializer()),
    FAULT("fault", Fault.serializer()), TRIP("trip", Trip.serializer()), TRIP_CHUNK("trip_chunk", TripChunk.serializer()),
    ADVICE("advice", Advice.serializer()),
}

/** Everything the screens show about the current car. */
data class CarData(
    val loaded: Boolean = false,
    val vehicles: List<Item<Vehicle>> = emptyList(),
    val vehicle: Item<Vehicle>? = null,
    val odometer: List<Item<OdometerEntry>> = emptyList(),
    val serviceItems: List<Item<ServiceItem>> = emptyList(),
    val services: List<Item<ServiceRecord>> = emptyList(),
    val expenses: List<Item<Expense>> = emptyList(),
    val scans: List<Item<Scan>> = emptyList(),
    val faults: List<Item<Fault>> = emptyList(),
    val trips: List<Item<Trip>> = emptyList(),
    val advice: List<Item<Advice>> = emptyList(),
) {
    val km: Double? = Maintenance.latestOdometer(odometer.map { it.value })?.km ?: vehicle?.value?.odometerKm
    val kmAt: Long? = Maintenance.latestOdometer(odometer.map { it.value })?.at ?: vehicle?.value?.odometerAt
    fun plan(now: Long) = Maintenance.status(serviceItems.map { it.value }, services.map { it.value }, km, now)
    val openFaults get() = faults.filter { it.value.status != "resolved" }

    /** The newest state of each system: a battery-only check must not hide what the full check found. */
    fun systems(): Map<CarSystem, Pair<SystemState, Item<Scan>>> = buildMap {
        for (s in scans) for (state in s.value.systems) if (state.system !in this) put(state.system, state to s)
    }
    fun latest(reading: String): Pair<Reading, Item<Scan>>? = scans.firstNotNullOfOrNull { s -> s.value.reading(reading)?.let { it to s } }
    fun history(reading: String): List<Pair<Long, Double>> = scans.mapNotNull { s -> s.value.reading(reading)?.let { s.value.startedAt to it.value } }.reversed()
}

@OptIn(ExperimentalCoroutinesApi::class)
class Garage(private val dao: RecordDao, private val settings: Settings, scope: CoroutineScope, private val onLocalChange: () -> Unit = {}) {

    val data: StateFlow<CarData> = settings.flow.map { it.vehicleId }.distinctUntilChanged().flatMapLatest { id ->
        val parts: List<Flow<List<Item<*>>>> = listOf(
            observe<Vehicle>(Kind.VEHICLE, ""), observe<OdometerEntry>(Kind.ODOMETER, id), observe<ServiceItem>(Kind.SERVICE_ITEM, id),
            observe<ServiceRecord>(Kind.SERVICE_RECORD, id), observe<Expense>(Kind.EXPENSE, id), observe<Scan>(Kind.SCAN, id),
            observe<Fault>(Kind.FAULT, id), observe<Trip>(Kind.TRIP, id), observe<Advice>(Kind.ADVICE, id),
        )
        combine(parts) { a ->
            @Suppress("UNCHECKED_CAST") fun <T> at(i: Int) = a[i] as List<Item<T>>
            CarData(
                loaded = true, vehicles = at<Vehicle>(0).sortedBy { it.value.name }, vehicle = at<Vehicle>(0).firstOrNull { it.id == id },
                odometer = at<OdometerEntry>(1).sortedByDescending { it.value.at }, serviceItems = at(2),
                services = at<ServiceRecord>(3).sortedByDescending { it.value.at }, expenses = at<Expense>(4).sortedByDescending { it.value.at },
                scans = at<Scan>(5).sortedByDescending { it.value.startedAt }, faults = at<Fault>(6).sortedByDescending { it.value.lastSeenAt ?: it.value.at },
                trips = at<Trip>(7).sortedByDescending { it.value.startedAt }, advice = at<Advice>(8).sortedByDescending { it.value.at },
            )
        }
    }.flowOn(Dispatchers.Default).stateIn(scope, SharingStarted.Eagerly, CarData())

    private fun <T> observe(kind: Kind, vehicleId: String): Flow<List<Item<*>>> =
        if (kind != Kind.VEHICLE && vehicleId.isEmpty()) kotlinx.coroutines.flow.flowOf(emptyList())
        else dao.observe(kind.type, vehicleId).map { rows -> rows.mapNotNull { decode<T>(kind, it) } }

    /** A record written by a newer app or a model may not fit: skip it rather than crash. */
    @Suppress("UNCHECKED_CAST")
    private fun <T> decode(kind: Kind, row: RecordRow): Item<T>? =
        runCatching { Item(row.id, PerdoJson.decodeFromString(kind.serializer as KSerializer<T & Any>, row.data) as T, row.author, row.updatedAt) }.getOrNull()

    suspend fun <T> get(kind: Kind, id: String): Item<T>? = dao.get(id)?.let { decode(kind, it) }

    suspend fun tripRows(tripId: String): List<TripChunk> =
        dao.chunkIds(tripId).mapNotNull { get<TripChunk>(Kind.TRIP_CHUNK, it)?.value }.sortedBy { it.index }

    @Suppress("UNCHECKED_CAST")
    private fun row(kind: Kind, id: String, vehicleId: String, value: Any) =
        RecordRow(id, if (kind == Kind.VEHICLE) "" else vehicleId, kind.type, PerdoJson.encodeToString(kind.serializer as KSerializer<Any>, value), nowMs())

    suspend fun save(kind: Kind, value: Any, id: String = newId(), vehicleId: String = settings.now.vehicleId): String {
        dao.upsert(listOf(row(kind, id, vehicleId, value)))
        onLocalChange()
        return id
    }

    suspend fun saveAll(kind: Kind, values: List<Pair<String, Any>>, vehicleId: String = settings.now.vehicleId) {
        dao.upsert(values.map { (id, v) -> row(kind, id, vehicleId, v) })
        onLocalChange()
    }

    suspend fun delete(id: String) {
        val r = dao.get(id) ?: return
        dao.upsert(listOf(r.copy(deleted = true, dirty = true, data = "{}", updatedAt = nowMs())))
        onLocalChange()
    }

    suspend fun deleteCheck(id: String) { delete("$id:raw"); delete(id) }
    suspend fun deleteTrip(id: String) { dao.chunkIds(id).forEach { delete(it) }; delete(id) }

    suspend fun createVehicle(v: Vehicle, id: String = newId()): String {
        save(Kind.VEHICLE, v, id)
        saveAll(Kind.SERVICE_ITEM, Maintenance.defaults.map { "item:$id:${it.key}" to it }, id)
        v.odometerKm?.let { save(Kind.ODOMETER, OdometerEntry(v.odometerAt ?: nowMs(), it, "manual"), vehicleId = id) }
        return id
    }

    suspend fun addOdometer(km: Double, source: String, at: Long = nowMs(), vehicleId: String = settings.now.vehicleId) {
        save(Kind.ODOMETER, OdometerEntry(at, km, source), vehicleId = vehicleId)
        val v = get<Vehicle>(Kind.VEHICLE, vehicleId) ?: return
        if ((v.value.odometerAt ?: 0) <= at) save(Kind.VEHICLE, v.value.copy(odometerKm = km, odometerAt = at), v.id)
    }

    /** Stores a check, its raw log, the mileage it found, and updates the list of faults. */
    suspend fun saveCheck(result: CheckResult, vehicleId: String = settings.now.vehicleId): String {
        val id = newId()
        save(Kind.SCAN, result.scan, id, vehicleId)
        save(Kind.SCAN_RAW, ScanRaw(id, result.raw), "$id:raw", vehicleId)
        result.scan.odometerKm?.let { addOdometer(it, "car", result.scan.finishedAt, vehicleId) }
        if (result.vin != null) get<Vehicle>(Kind.VEHICLE, vehicleId)?.let { v ->
            if (v.value.vin.isBlank()) save(Kind.VEHICLE, v.value.copy(vin = result.vin!!), v.id)
        }
        val known = dao.list(Kind.FAULT.type, vehicleId).mapNotNull { decode<Fault>(Kind.FAULT, it) }
        saveAll(Kind.FAULT, Faults.merge(vehicleId, known, result.scan), vehicleId)
        return id
    }

    companion object { @OptIn(ExperimentalUuidApi::class) fun newId(): String = Uuid.random().toString() }
}

object Faults {
    fun id(vehicleId: String, d: Dtc) = "fault:$vehicleId:${d.ecu}:${d.code}"

    /** New codes appear, known ones are refreshed, and a code its own unit no longer reports is closed. */
    fun merge(vehicleId: String, known: List<Item<Fault>>, scan: Scan): List<Pair<String, Fault>> {
        val found = scan.dtcs.associateBy { id(vehicleId, it) }
        val byId = known.associateBy { it.id }
        val seen = found.map { (id, d) ->
            val old = byId[id]?.value
            id to (old ?: Fault(at = scan.finishedAt, code = d.code, ecu = d.ecu, firstSeenAt = scan.finishedAt))
                .copy(status = if (d.state == "pending") "watching" else "active", lastSeenAt = scan.finishedAt)
        }
        val answered = scan.ecus.filter { it.codesRead }.map { it.id }.toSet()
        val gone = known.filter { !it.value.manual && it.value.status != "resolved" && it.id !in found && it.value.ecu in answered }
            .map { it.id to it.value.copy(status = "resolved") }
        return seen + gone
    }
}
