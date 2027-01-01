@file:OptIn(ExperimentalWasmJsInterop::class)
package app.perdolet.data

import app.perdolet.Bridge
import app.perdolet.core.PerdoJson
import app.perdolet.core.nowMs
import app.perdolet.done
import app.perdolet.text
import app.perdolet.ui.APP_VERSION_CODE
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

class Updates(private val settings: Settings) {
    private val mutable = MutableStateFlow<UpdateState>(UpdateState.Unknown)
    val state = mutable.asStateFlow()

    suspend fun check() {
        if (mutable.value is UpdateState.Installing) return
        mutable.value = UpdateState.Checking
        mutable.value = try {
            val r = PerdoJson.decodeFromString<Release>(Bridge.version().text())
            if (r.versionCode > APP_VERSION_CODE) UpdateState.Available(r) else UpdateState.Latest
        } catch (e: CancellationException) { throw e } catch (e: Throwable) { UpdateState.Offline }
    }

    fun shouldOffer(r: Release) = nowMs() - settings.number("later_${r.versionCode}") > 86_400_000
    fun later(r: Release) = settings.setNumber("later_${r.versionCode}", nowMs())
    fun mayInstall() = true

    /** The new files are fetched in the background, then the page opens again on them. */
    suspend fun install(r: Release) {
        mutable.value = UpdateState.Installing(r)
        try { Bridge.update().done() } catch (e: CancellationException) { throw e } catch (e: Throwable) { mutable.value = UpdateState.Failed(r) }
    }
}
