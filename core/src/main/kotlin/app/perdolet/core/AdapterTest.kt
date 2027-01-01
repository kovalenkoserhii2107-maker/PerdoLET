package app.perdolet.core

enum class AdapterVerdict { GOOD, SHORT_ONLY, NO_CAR, POOR }

data class AdapterTestResult(
    val verdict: AdapterVerdict, val info: AdapterInfo, val volts: Double?, val carAnswers: Boolean,
    val flowControl: Boolean, val longReplies: Int, val longTotal: Int, val averageMs: Int,
)

/** Shows within seconds whether a cheap adapter can do the job, while it can still be returned to the shop. */
class AdapterTest(private val elm: Elm327, private val profile: Profile, private val clock: () -> Long = System::currentTimeMillis) {
    suspend fun run(onStep: (Int) -> Unit = {}): AdapterTestResult {
        val info = elm.info ?: elm.initialize()
        onStep(1)
        val volts = elm.socketVoltage()
        val engine = profile.ecu("engine")
        val awake = elm.request(engine.tx, engine.rx, "0100") is ObdReply.Data
        onStep(2)
        var good = 0
        val started = clock()
        val rounds = 5
        if (awake) repeat(rounds) {
            for (id in listOf("battery", "cells")) {
                val c = profile.command(id)
                val ecu = profile.ecu(c.ecu)
                if (elm.request(ecu.tx, ecu.rx, c.request) is ObdReply.Data) good++
            }
            onStep(3 + it)
        }
        val total = rounds * 2
        val verdict = when {
            !awake -> AdapterVerdict.NO_CAR
            good >= total - 1 -> AdapterVerdict.GOOD
            good == 0 -> AdapterVerdict.SHORT_ONLY
            else -> AdapterVerdict.POOR
        }
        return AdapterTestResult(verdict, info, volts, awake, info.flowControl, good, if (awake) total else 0, if (awake) ((clock() - started) / total).toInt() else 0)
    }
}
