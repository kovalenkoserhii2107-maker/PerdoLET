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
import app.perdolet.ui.Root
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@OptIn(ExperimentalComposeUiApi::class)
fun main() {
    MainScope().launch {
        Bridge.ready.done()
        val app = App(Db(RecordDao.load()))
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
