package app.perdolet.data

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
