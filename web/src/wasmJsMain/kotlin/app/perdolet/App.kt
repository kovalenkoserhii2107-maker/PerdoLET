package app.perdolet

import app.perdolet.data.*
import app.perdolet.link.CarLink
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** The same parts as the Android app. The car is out of reach from a browser, so there is no adapter. */
class App(val db: Db) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val settings = Settings()
    val cloud = Cloud(settings)
    val photos = Photos()
    val sync = Sync(db.records(), settings, cloud, photos, ProfileStore({ Bridge.get("profile") }, { Bridge.set("profile", it) }), scope)
    val garage = Garage(db.records(), settings, scope) { sync.soon() }
    val updates = Updates(settings)
    val link = CarLink(settings, garage, null, sync::profile, scope)
}
