package app.perdolet.data

import app.perdolet.BuildConfig
import app.perdolet.core.PerdoJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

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
@Serializable data class GarageInfo(
    val name: String, val thisDevice: String, val devices: List<DeviceInfo>, val mcpUrl: String, val assistants: List<AssistantInfo>,
)
@Serializable data class CodeReply(val code: String, val expiresAt: Long)
@Serializable data class Release(
    val versionCode: Int, val versionName: String, val sha256: String, val size: Long, val url: String, val notes: Map<String, List<String>> = emptyMap(),
)

class Cloud(private val settings: Settings, private val base: String = BuildConfig.SERVER_URL) {
    suspend fun join(code: String, device: String): JoinReply =
        json(call("POST", "/v1/join", """{"code":${q(code)},"deviceName":${q(device)}}""".toByteArray(), auth = false))

    suspend fun sync(r: SyncRequest): SyncReply = json(call("POST", "/v1/sync", PerdoJson.encodeToString(SyncRequest.serializer(), r).toByteArray()))
    suspend fun garage(): GarageInfo = json(call("GET", "/v1/garage"))
    suspend fun code(kind: String): CodeReply = json(call("POST", "/v1/codes", """{"kind":"$kind"}""".toByteArray()))
    suspend fun removeDevice(id: String) { call("DELETE", "/v1/devices/$id") }
    suspend fun removeAssistant(id: String) { call("DELETE", "/v1/assistants/$id") }
    suspend fun profile(): String? = try { String(call("GET", "/v1/profile")) } catch (e: CloudError) { if (e.status == 404) null else throw e }
    suspend fun putPhoto(id: String, file: File) { call("PUT", "/v1/files/$id", withContext(Dispatchers.IO) { file.readBytes() }, type = "image/jpeg") }
    suspend fun photo(id: String): ByteArray = call("GET", "/v1/files/$id")
    suspend fun release(): Release? = try { json(call("GET", "/v1/app", auth = false)) } catch (e: CloudError) { if (e.status == 404) null else throw e }

    suspend fun download(url: String, to: File, onProgress: (Long) -> Unit) = withContext(Dispatchers.IO) {
        if (!url.startsWith("$base/")) throw IOException("Unexpected address")
        val c = open(url)
        try {
            if (c.responseCode != 200) throw CloudError(c.responseCode, "download")
            c.inputStream.use { input -> to.outputStream().use { out ->
                val buffer = ByteArray(64 * 1024)
                var done = 0L
                while (true) {
                    val n = input.read(buffer); if (n < 0) break
                    out.write(buffer, 0, n); done += n; onProgress(done)
                    ensureActive()
                }
            } }
        } finally { c.disconnect() }
    }

    private inline fun <reified T> json(b: ByteArray): T = PerdoJson.decodeFromString(String(b))
    private fun q(s: String) = PerdoJson.encodeToString(kotlinx.serialization.serializer<String>(), s)
    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 15_000; readTimeout = 30_000 }

    private suspend fun call(method: String, path: String, body: ByteArray? = null, auth: Boolean = true, type: String = "application/json"): ByteArray =
        withContext(Dispatchers.IO) {
            val c = open(base + path)
            try {
                c.requestMethod = method
                if (auth) c.setRequestProperty("Authorization", "Bearer ${settings.token ?: throw CloudError(401, "unauthorized")}")
                if (body != null) {
                    c.doOutput = true
                    c.setRequestProperty("Content-Type", type)
                    c.setFixedLengthStreamingMode(body.size)
                    c.outputStream.use { it.write(body) }
                }
                val status = c.responseCode
                if (status !in 200..299) {
                    val text = c.errorStream?.use { String(it.readBytes()) }.orEmpty()
                    throw CloudError(status, Regex("\"error\":\"(\\w+)\"").find(text)?.groupValues?.get(1) ?: "http_$status")
                }
                c.inputStream.use { it.readBytes() }
            } finally { c.disconnect() }
        }
}
