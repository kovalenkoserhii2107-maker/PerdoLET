package app.perdolet.data

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings as SystemSettings
import androidx.core.content.IntentCompat
import app.perdolet.App
import app.perdolet.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.security.MessageDigest

class Updates(private val context: Context, private val cloud: Cloud, private val settings: Settings) {
    private suspend fun download(url: String, to: File, onProgress: (Long) -> Unit) = withContext(Dispatchers.IO) {
        if (!url.startsWith("$SERVER_URL/")) throw IOException("Unexpected address")
        val c = connect(url)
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

    private val mutable = MutableStateFlow<UpdateState>(UpdateState.Unknown)
    val state = mutable.asStateFlow()

    suspend fun check() {
        if (mutable.value is UpdateState.Downloading || mutable.value is UpdateState.Installing) return
        mutable.value = UpdateState.Checking
        mutable.value = try {
            val r = cloud.release()
            if (r != null && r.versionCode > BuildConfig.VERSION_CODE) UpdateState.Available(r) else UpdateState.Latest
        } catch (e: IOException) { UpdateState.Offline } catch (e: IllegalArgumentException) { UpdateState.Offline }
    }

    /** "Later" keeps the offer quiet for a day; the button in settings still works. */
    fun shouldOffer(r: Release) = System.currentTimeMillis() - settings.number("later_${r.versionCode}") > 86_400_000
    fun later(r: Release) = settings.setNumber("later_${r.versionCode}", System.currentTimeMillis())

    fun mayInstall() = context.packageManager.canRequestPackageInstalls()
    fun permissionIntent() = Intent(SystemSettings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))

    suspend fun install(r: Release) {
        val dir = File(context.cacheDir, "updates").apply { deleteRecursively(); mkdirs() }
        val apk = File(dir, "update.apk")
        mutable.value = UpdateState.Downloading(r, 0f)
        try {
            download(r.url, apk) { mutable.value = UpdateState.Downloading(r, (it.toFloat() / r.size).coerceIn(0f, 1f)) }
            withContext(Dispatchers.IO) {
                if (sha256(apk) != r.sha256) throw IOException("The file is damaged")
                commit(apk)
            }
            mutable.value = UpdateState.Installing(r)
        } catch (e: CancellationException) {
            mutable.value = UpdateState.Available(r); throw e
        } catch (e: IOException) {
            mutable.value = UpdateState.Failed(r)
        } catch (e: SecurityException) {
            mutable.value = UpdateState.Failed(r)
        }
    }

    fun onInstallResult(ok: Boolean, cancelled: Boolean) {
        val r = (mutable.value as? UpdateState.Installing)?.release ?: return
        mutable.value = if (ok) UpdateState.Latest else if (cancelled) UpdateState.Available(r) else UpdateState.Failed(r)
    }

    private fun sha256(f: File): String {
        val d = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { i -> val b = ByteArray(64 * 1024); while (true) { val n = i.read(b); if (n < 0) break; d.update(b, 0, n) } }
        return d.digest().joinToString("") { "%02x".format(it) }
    }

    /** Android itself refuses an APK signed with another key, so a swapped file cannot replace the app. */
    private fun commit(apk: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            s.openWrite("app", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            s.commit(PendingIntent.getBroadcast(context, id, Intent(context, InstallReceiver::class.java), flags).intentSender)
        }
    }
}

class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as App
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            else -> app.updates.onInstallResult(status == PackageInstaller.STATUS_SUCCESS, status == PackageInstaller.STATUS_FAILURE_ABORTED)
        }
    }
}
