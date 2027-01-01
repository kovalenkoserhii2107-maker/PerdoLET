@file:OptIn(ExperimentalWasmJsInterop::class)
package app.perdolet

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.window.ComposeViewport
import app.perdolet.data.Db
import app.perdolet.data.RecordDao
import app.perdolet.ui.AppTheme
import app.perdolet.ui.OUR_COLOR
import app.perdolet.ui.Root
import app.perdolet.ui.loadCar
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

@OptIn(ExperimentalComposeUiApi::class)
fun main() {
    MainScope().launch {
        Bridge.ready.done()
        val app = App(Db(RecordDao.load()))
        // The car is the first thing on the first screen, so it is read before the screen shows, or a moment later on a slow line.
        withTimeoutOrNull(900) { loadCar(app.garage.data.first { it.loaded }.vehicle?.value?.color?.ifEmpty { null } ?: OUR_COLOR) }
        ComposeViewport("app") {
            val prefs by app.settings.flow.collectAsState()
            val dark = isSystemInDarkTheme()
            LaunchedEffect(dark, prefs.lang) { Bridge.look(dark, prefs.lang.tag) }
            LaunchedEffect(Unit) { Bridge.started() }
            AppTheme(prefs, dark) { Root(app, onLanguage = { lang -> app.settings.update { it.copy(lang = lang) } }) }
        }
        Bridge.onVisible { app.sync.soon() }
        // A check made on the other phone shows up while this page is open.
        while (true) { app.sync.soon(); delay(60_000) }
    }
}
