package app.perdolet.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class Lang(val tag: String, val label: String) { RU("ru", "Русский"), UK("uk", "Українська"), EN("en", "English") }

data class Prefs(
    val lang: Lang = Lang.RU,
    val miles: Boolean = false,
    val currency: String = "UAH",
    val host: String = "192.168.0.10",
    val port: Int = 35000,
    val vehicleId: String = "",
    val onboarded: Boolean = false,
    val garageId: String = "",
    val garageName: String = "",
    val lastSync: Long = 0,
) {
    val demo get() = vehicleId == DEMO
    val joined get() = garageId.isNotEmpty()
    companion object { const val DEMO = "demo" }
}

class Settings(context: Context) {
    private val p: SharedPreferences = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val secret: SharedPreferences = context.getSharedPreferences("secret", Context.MODE_PRIVATE)
    private val state = MutableStateFlow(load(context))
    val flow: StateFlow<Prefs> = state.asStateFlow()
    val now get() = state.value

    private fun load(context: Context): Prefs {
        val system = context.resources.configuration.locales[0].language
        val d = Prefs()
        return Prefs(
            lang = Lang.entries.firstOrNull { it.tag == p.getString("lang", system) } ?: Lang.EN,
            miles = p.getBoolean("miles", d.miles),
            currency = p.getString("currency", null) ?: d.currency,
            host = p.getString("host", null) ?: d.host,
            port = p.getInt("port", d.port),
            vehicleId = p.getString("vehicleId", null) ?: "",
            onboarded = p.getBoolean("onboarded", false),
            // Without the key (for example after restoring a backup) this phone is not in the garage.
            garageId = if (secret.contains("token")) p.getString("garageId", null) ?: "" else "",
            garageName = p.getString("garageName", null) ?: "",
            lastSync = p.getLong("lastSync", 0),
        )
    }

    @Synchronized
    fun update(change: (Prefs) -> Prefs) {
        val n = change(state.value)
        p.edit(commit = true) {
            putString("lang", n.lang.tag); putBoolean("miles", n.miles); putString("currency", n.currency)
            putString("host", n.host); putInt("port", n.port); putString("vehicleId", n.vehicleId); putBoolean("onboarded", n.onboarded)
            putString("garageId", n.garageId); putString("garageName", n.garageName); putLong("lastSync", n.lastSync)
        }
        state.value = n
    }

    var token: String?
        get() = secret.getString("token", null)
        set(v) = secret.edit(commit = true) { if (v == null) remove("token") else putString("token", v) }
    var cursor: Long
        get() = secret.getLong("cursor", 0)
        set(v) = secret.edit { putLong("cursor", v) }

    fun number(key: String): Long = p.getLong("n_$key", 0)
    fun setNumber(key: String, v: Long) = p.edit { putLong("n_$key", v) }
    fun words(key: String): Set<String> = p.getStringSet("s_$key", null).orEmpty().toSet()
    fun setWords(key: String, v: Set<String>) = p.edit { putStringSet("s_$key", v) }
}
