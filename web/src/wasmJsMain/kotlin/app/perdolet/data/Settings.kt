package app.perdolet.data

import app.perdolet.Bridge
import app.perdolet.core.PerdoJson
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable

class Settings {
    @Serializable
    private data class Saved(
        val lang: String, val miles: Boolean, val currency: String, val vehicleId: String, val onboarded: Boolean, val garageId: String, val garageName: String, val lastSync: Long,
    )
    private val state = MutableStateFlow(load())
    val flow: StateFlow<Prefs> = state.asStateFlow()
    val now get() = state.value

    private fun load(): Prefs {
        val s = Bridge.get("settings")?.let { runCatching { PerdoJson.decodeFromString<Saved>(it) }.getOrNull() }
        fun lang(tag: String) = Lang.entries.firstOrNull { it.tag == tag }
        if (s == null) return Prefs(lang = lang(Bridge.language()) ?: Lang.EN)
        return Prefs(
            lang = lang(s.lang) ?: Lang.EN, miles = s.miles, currency = s.currency, vehicleId = s.vehicleId, onboarded = s.onboarded,
            garageId = if (token != null) s.garageId else "", garageName = s.garageName, lastSync = s.lastSync,
        )
    }

    fun update(change: (Prefs) -> Prefs) {
        val n = change(state.value)
        Bridge.set("settings", PerdoJson.encodeToString(Saved.serializer(), Saved(n.lang.tag, n.miles, n.currency, n.vehicleId, n.onboarded, n.garageId, n.garageName, n.lastSync)))
        state.value = n
    }

    var token: String?
        get() = Bridge.get("token")
        set(v) = Bridge.set("token", v)
    var cursor: Long
        get() = Bridge.get("cursor")?.toLongOrNull() ?: 0
        set(v) = Bridge.set("cursor", v.toString())

    fun number(key: String): Long = Bridge.get("n_$key")?.toLongOrNull() ?: 0
    fun setNumber(key: String, v: Long) = Bridge.set("n_$key", v.toString())
    fun words(key: String): Set<String> = Bridge.get("s_$key")?.split('\n')?.filter { it.isNotEmpty() }?.toSet().orEmpty()
    fun setWords(key: String, v: Set<String>) = Bridge.set("s_$key", v.joinToString("\n"))
}
