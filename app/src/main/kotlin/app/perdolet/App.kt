package app.perdolet

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.perdolet.core.Maintenance
import app.perdolet.core.ServiceStatus
import app.perdolet.data.*
import app.perdolet.link.CarLink
import app.perdolet.link.WifiAdapter
import app.perdolet.ui.Labels
import app.perdolet.ui.S
import app.perdolet.ui.of
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import java.io.File
import java.util.concurrent.TimeUnit

class App : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    lateinit var settings: Settings private set
    lateinit var db: Db private set
    lateinit var garage: Garage private set
    lateinit var cloud: Cloud private set
    lateinit var photos: Photos private set
    lateinit var sync: Sync private set
    lateinit var updates: Updates private set
    lateinit var link: CarLink private set

    override fun onCreate() {
        super.onCreate()
        settings = Settings(this)
        db = Db.open(this)
        cloud = Cloud(settings)
        photos = Photos(this)
        sync = Sync(db.records(), settings, cloud, photos, File(filesDir, "profile.json").let { f -> ProfileStore({ f.takeIf { it.exists() }?.readText() }, { f.writeText(it) }) }, scope)
        garage = Garage(db.records(), settings, scope) { sync.soon() }
        updates = Updates(this, cloud, settings)
        link = CarLink(settings, garage, WifiAdapter(this), sync::profile, scope)
        runCatching {
            WorkManager.getInstance(this).enqueueUniquePeriodicWork(
                "daily", ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<DailyWorker>(12, TimeUnit.HOURS).setConstraints(Constraints(requiredNetworkType = NetworkType.CONNECTED)).build(),
            )
        }
    }
}

/** Uploads what is left and reminds once about service that has come due. */
class DailyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as App
        app.sync.run()
        if (!app.settings.now.onboarded || app.settings.now.demo) return Result.success()
        val data = app.garage.data.first { it.loaded }
        val due = Maintenance.status(data.serviceItems.map { it.value }, data.services.map { it.value }, data.km, System.currentTimeMillis()).filter { it.status == ServiceStatus.OVERDUE }
        val told = app.settings.words("told")
        // The key includes the last service, so the next time it comes due it is news again.
        val keys = due.associateBy { "${it.item.key}@${it.last?.at ?: 0}" }
        val fresh = keys.filterKeys { it !in told }.values
        app.settings.setWords("told", keys.keys)
        if (fresh.isNotEmpty() && (android.os.Build.VERSION.SDK_INT < 33 || app.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == android.content.pm.PackageManager.PERMISSION_GRANTED)) {
            val lang = app.settings.now.lang
            val m = app.getSystemService(NotificationManager::class.java)
            m.createNotificationChannel(NotificationChannel("service", S.tabService.of(lang), NotificationManager.IMPORTANCE_DEFAULT))
            val open = PendingIntent.getActivity(app, 2, Intent(app, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            m.notify(8, Notification.Builder(app, "service").setSmallIcon(R.drawable.ic_notification).setContentTitle(S.serviceOverdue.of(lang))
                .setContentText(fresh.joinToString(", ") { Labels.service(it.item.key, it.item.title).of(lang) }).setContentIntent(open).setAutoCancel(true).build())
        }
        return Result.success()
    }
}
