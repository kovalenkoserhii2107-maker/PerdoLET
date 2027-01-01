@file:OptIn(ExperimentalWasmJsInterop::class)
package app.perdolet.data

import app.perdolet.Bridge
import app.perdolet.core.IOException
import app.perdolet.core.PerdoJson
import app.perdolet.text
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlin.io.encoding.Base64

/** The page and the cloud live at the same address. */
val SERVER_URL: String = Bridge.text("origin")

suspend fun http(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpReply {
    val json = headers["Content-Type"] == "application/json"
    val reply = try {
        Bridge.http(method, url, PerdoJson.encodeToString(MapSerializer(String.serializer(), String.serializer()), headers), if (json) body?.decodeToString() else null, if (!json) body?.let { Base64.encode(it) } else null).text()
    } catch (e: CancellationException) { throw e } catch (e: Throwable) { throw IOException(e.message) }
    // "200 T…" is text, "200 B…" is base64.
    val content = reply.substring(5)
    return HttpReply(reply.take(3).toInt(), if (reply[4] == 'B') Base64.decode(content) else content.encodeToByteArray())
}
