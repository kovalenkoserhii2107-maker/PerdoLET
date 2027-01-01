package app.perdolet.link

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import app.perdolet.App
import app.perdolet.MainActivity
import app.perdolet.R
import app.perdolet.core.DriveKind
import app.perdolet.ui.S
import app.perdolet.ui.Units
import app.perdolet.ui.of
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Keeps recording while the screen is off or another app, such as the navigator, is open. */
class DriveService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var wake: PowerManager.WakeLock? = null
    private val app get() = application as App

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { app.link.stopDrive(); return START_NOT_STICKY }
        ServiceCompat.startForeground(this, ID, notification(null), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        if (app.link.drive.value == null) { stopSelf(); return START_NOT_STICKY }
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "perdolet:drive").apply { acquire(6 * 3_600_000L) }
        scope.launch {
            var shownAt = 0L
            app.link.drive.collect { s ->
                if (s == null) { stopSelf(); return@collect }
                val now = System.currentTimeMillis()
                if (now - shownAt > 5000) { shownAt = now; getSystemService(NotificationManager::class.java).notify(ID, notification(s)) }
            }
        }
        return START_NOT_STICKY
    }

    private fun notification(s: DriveState?): Notification {
        val lang = app.settings.now.lang
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("drive", S.driveRecording.of(lang), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, DriveService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val text = when {
            s == null -> S.connecting.of(lang)
            !s.connected -> S.waitingAdapter.of(lang)
            else -> Units(app.settings.now).distance(s.distanceKm, 1)
        }
        return Notification.Builder(this, "drive").setSmallIcon(R.drawable.ic_notification).setContentTitle(S.driveRecording.of(lang)).setContentText(text)
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, S.finish.of(lang), stop).build()).build()
    }

    override fun onDestroy() { scope.cancel(); wake?.let { if (it.isHeld) it.release() } }

    companion object {
        private const val ID = 7
        private const val STOP = "stop"
        fun start(app: App, kind: DriveKind) {
            if (app.link.startDrive(kind)) ContextCompat.startForegroundService(app, Intent(app, DriveService::class.java))
        }
    }
}
