package app.perdolet

import android.content.Context
import android.content.res.Configuration
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.perdolet.data.Lang
import app.perdolet.data.Settings
import app.perdolet.ui.AppTheme
import app.perdolet.ui.Root
import java.util.Locale

class MainActivity : ComponentActivity() {
    /** System pieces such as the calendar follow the language chosen in the app. */
    override fun attachBaseContext(base: Context) {
        val c = Configuration(base.resources.configuration)
        c.setLocale(Locale.forLanguageTag(when (Settings(base).now.lang) { Lang.RU -> "ru-UA"; Lang.UK -> "uk-UA"; Lang.EN -> "en-GB" }))
        super.attachBaseContext(base.createConfigurationContext(c))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val app = application as App
        setContent {
            val prefs by app.settings.flow.collectAsStateWithLifecycle()
            AppTheme(prefs) { Root(app, onLanguage = { lang -> app.settings.update { it.copy(lang = lang) }; recreate() }) }
        }
    }

    override fun onStart() {
        super.onStart()
        (application as App).sync.soon()
    }
}
