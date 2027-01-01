package app.perdolet.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.max

/** Receipt photos: small JPEGs on the phone, a copy in the cloud. */
class Photos(private val context: Context) {
    private val dir = File(context.filesDir, "photos").apply { mkdirs() }
    private fun file(id: String) = File(dir, "$id.jpg")
    private fun marker(id: String) = File(dir, "$id.pending")

    suspend fun add(uri: Uri): String? = withContext(Dispatchers.IO) {
        runCatching {
            val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, info, _ ->
                val longest = max(info.size.width, info.size.height)
                if (longest > 1600) d.setTargetSize(max(1, info.size.width * 1600 / longest), max(1, info.size.height * 1600 / longest))
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
            val id = Garage.newId()
            file(id).outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
            marker(id).createNewFile()
            id
        }.getOrNull()
    }

    fun newCameraUri(): Uri {
        val f = File(context.cacheDir, "shared").apply { mkdirs() }.resolve("camera.jpg")
        return FileProvider.getUriForFile(context, "app.perdolet.files", f)
    }

    suspend fun load(id: String, cloud: Cloud): ImageBitmap? = withContext(Dispatchers.IO) {
        runCatching {
            val f = file(id)
            if (!f.exists()) f.writeBytes(cloud.photo(id))
            BitmapFactory.decodeFile(f.path)?.asImageBitmap()
        }.getOrNull()
    }

    suspend fun uploadPending(cloud: Cloud) {
        for (m in dir.listFiles { f -> f.extension == "pending" }.orEmpty()) {
            val id = m.nameWithoutExtension
            if (file(id).exists()) cloud.putPhoto(id, file(id).readBytes())
            m.delete()
        }
    }
}
