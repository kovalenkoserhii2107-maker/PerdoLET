package app.perdolet.data

import app.perdolet.core.PerdoJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import app.perdolet.core.IOException

class CloudError(val status: Int, val code: String) : IOException("$status $code")

@Serializable data class JoinReply(val token: String, val deviceId: String, val garageId: String, val garageName: String)
@Serializable data class Change(
    val id: String, val vehicleId: String = "", val type: String, val data: JsonElement, val updatedAt: Long,
    val deleted: Boolean = false, val author: String? = null,
)
@Serializable data class SyncRequest(val cursor: Long, val changes: List<Change>)
@Serializable data class SyncReply(val cursor: Long, val hasMore: Boolean, val changes: List<Change>)
@Serializable data class DeviceInfo(val id: String, val name: String, val lastSeen: Long)
@Serializable data class AssistantInfo(val id: String, val name: String, val connectedAt: Long)
@Serializable data class LinkInfo(val url: String, val usedAt: Long? = null)
@Serializable data class GarageInfo(
    val name: String, val thisDevice: String, val devices: List<DeviceInfo>, val mcpUrl: String, val assistants: List<AssistantInfo>, val link: LinkInfo? = null,
)
@Serializable data class CodeReply(val code: String, val expiresAt: Long)
@Serializable data class Release(
    val versionCode: Int, val versionName: String, val sha256: String, val size: Long, val url: String, val notes: Map<String, List<String>> = emptyMap(),
)

class HttpReply(val status: Int, val body: ByteArray)

class Cloud(private val settings: Settings, private val base: String = SERVER_URL) {
    suspend fun join(code: String, device: String): JoinReply =
        json(call("POST", "/v1/join", """{"code":${q(code)},"deviceName":${q(device)}}""".encodeToByteArray(), auth = false))

    suspend fun sync(r: SyncRequest): SyncReply = json(call("POST", "/v1/sync", PerdoJson.encodeToString(SyncRequest.serializer(), r).encodeToByteArray()))
    suspend fun garage(): GarageInfo = json(call("GET", "/v1/garage"))
    suspend fun code(kind: String): CodeReply = json(call("POST", "/v1/codes", """{"kind":"$kind"}""".encodeToByteArray()))
    suspend fun makeLink(): LinkInfo = json(call("POST", "/v1/link"))
    suspend fun dropLink() { call("DELETE", "/v1/link") }
    suspend fun removeDevice(id: String) { call("DELETE", "/v1/devices/$id") }
    suspend fun removeAssistant(id: String) { call("DELETE", "/v1/assistants/$id") }
    suspend fun profile(): String? = try { call("GET", "/v1/profile").decodeToString() } catch (e: CloudError) { if (e.status == 404) null else throw e }
    suspend fun putPhoto(id: String, jpeg: ByteArray) { call("PUT", "/v1/files/$id", jpeg, type = "image/jpeg") }
    suspend fun photo(id: String): ByteArray = call("GET", "/v1/files/$id")
    suspend fun release(): Release? = try { json(call("GET", "/v1/app", auth = false)) } catch (e: CloudError) { if (e.status == 404) null else throw e }

    private inline fun <reified T> json(b: ByteArray): T = PerdoJson.decodeFromString(b.decodeToString())
    private fun q(s: String) = PerdoJson.encodeToString(kotlinx.serialization.serializer<String>(), s)

    private suspend fun call(method: String, path: String, body: ByteArray? = null, auth: Boolean = true, type: String = "application/json"): ByteArray {
        val headers = buildMap {
            if (auth) put("Authorization", "Bearer ${settings.token ?: throw CloudError(401, "unauthorized")}")
            if (body != null) put("Content-Type", type)
        }
        val r = http(method, base + path, headers, body)
        if (r.status !in 200..299) throw CloudError(r.status, Regex("\"error\":\"(\\w+)\"").find(r.body.decodeToString())?.groupValues?.get(1) ?: "http_${r.status}")
        return r.body
    }
}
