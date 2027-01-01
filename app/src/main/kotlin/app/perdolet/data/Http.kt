package app.perdolet.data

import app.perdolet.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

const val SERVER_URL = BuildConfig.SERVER_URL

internal fun connect(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 15_000; readTimeout = 30_000 }

suspend fun http(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpReply = withContext(Dispatchers.IO) {
    val c = connect(url)
    try {
        c.requestMethod = method
        headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
        if (body != null) { c.doOutput = true; c.setFixedLengthStreamingMode(body.size); c.outputStream.use { it.write(body) } }
        val status = c.responseCode
        HttpReply(status, (if (status in 200..299) c.inputStream else c.errorStream)?.use { it.readBytes() } ?: ByteArray(0))
    } finally { c.disconnect() }
}
