@file:OptIn(ExperimentalWasmJsInterop::class)
package app.perdolet.data

import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.decodeToImageBitmap
import app.perdolet.Bridge
import app.perdolet.done
import app.perdolet.text
import kotlin.io.encoding.Base64

/** Receipt photos. bridge.js shrinks them and keeps them in the browser's database until they are uploaded. */
class Photos {
    suspend fun add(camera: Boolean): String? = runCatching { Bridge.pickPhoto(camera).text().ifEmpty { null } }.getOrNull()

    suspend fun load(id: String, cloud: Cloud): ImageBitmap? = runCatching {
        val kept = Bridge.photo(id).text()
        val bytes = if (kept.isNotEmpty()) Base64.decode(kept) else cloud.photo(id).also { Bridge.keepPhoto(id, Base64.encode(it)).done() }
        bytes.decodeToImageBitmap()
    }.getOrNull()

    suspend fun uploadPending(cloud: Cloud) {
        for (id in Bridge.pendingPhotos().text().split(' ').filter { it.isNotEmpty() }) {
            cloud.putPhoto(id, Base64.decode(Bridge.photo(id).text()))
            Bridge.photoSent(id).done()
        }
    }
}
