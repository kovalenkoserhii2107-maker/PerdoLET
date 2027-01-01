package app.perdolet.core

import kotlinx.coroutines.delay

/** One question, one answer: sends a line to the adapter and returns everything up to the '>' prompt. */
interface ObdTransport {
    suspend fun exchange(command: String, timeoutMs: Long): String
    /** For commands that run until interrupted: collects everything for a while, then stops them. */
    suspend fun listen(command: String, ms: Long): String
    fun close()
}

class AdapterTimeout(command: String) : IOException("No reply to $command")

data class RawExchange(val at: Long, val tx: String, val command: String, val reply: String)

sealed interface ObdReply {
    data class Data(val bytes: IntArray) : ObdReply {
        override fun equals(other: Any?) = other is Data && bytes.contentEquals(other.bytes)
        override fun hashCode() = bytes.contentHashCode()
    }
    /** The control unit is alive but refused the request. */
    data class Refused(val code: Int) : ObdReply
    data object Silent : ObdReply
    /** Frames went missing: typical of cheap adapters on long replies. */
    data object Incomplete : ObdReply
    /** "Wait, still working", and then nothing within the time the adapter was told to wait. */
    data object Pending : ObdReply
    data class Failed(val text: String) : ObdReply
}

data class AdapterInfo(val name: String, val version: String, val flowControl: Boolean, val protocol: String = "")

/** Talks to an ELM327-compatible adapter on the car's 11-bit 500 kbit/s CAN bus. */
class Elm327(private val transport: ObdTransport, private val clock: () -> Long = ::nowMs) {
    val log = ArrayDeque<RawExchange>()
    var logging = true
    var info: AdapterInfo? = null
        private set

    private var tx = ""
    private var rx = ""
    private var flowControl = true
    private var gapMs = 0
    private var window = NORMAL_WINDOW
    private var lastRaw = ""
    /** Units that have answered at least once: silence from them is an accident worth a second try. */
    private val alive = HashSet<String>()

    suspend fun initialize(): AdapterInfo {
        tx = ""; rx = ""; gapMs = 0; window = NORMAL_WINDOW
        val banner = reset()
        val understood = listOf("ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATAL").filter { setup(it) }
        val protocol = setup("ATSP6")
        if (!protocol && understood.isEmpty()) throw IOException("This is not an ELM327 adapter")
        setup("ATAT1"); setup("ATST" + hex(NORMAL_WINDOW / 4))
        val version = quietly("ATI").ifBlank { banner }
        flowControl = listOf("ATFCSH7E0", "ATFCSD300000", "ATFCSM1").all { setup(it) }
        if (!flowControl) setup("ATFCSM0")
        return AdapterInfo(banner.lines().lastOrNull { it.isNotBlank() }?.trim().orEmpty().ifEmpty { "ELM327" }, version.trim(), flowControl, if (protocol) "CAN 11/500" else "?")
            .also { info = it }
    }

    /** Right after power-up, or after another program, the first question may get lost. */
    private suspend fun reset(): String {
        for ((command, wait) in listOf("ATZ" to 4000L, "ATZ" to 3000L, "ATWS" to 3000L)) {
            val reply = try { send(command, wait) } catch (e: AdapterTimeout) { continue }
            delay(SETTLE_MS) // some clones print the prompt twice
            return reply
        }
        throw IOException("The adapter does not answer")
    }

    /** Voltage at the diagnostic socket, measured by the adapter itself. Works with the car asleep. */
    suspend fun socketVoltage(): Double? =
        Regex("""(\d{1,2}\.\d)\d?\s*V?""").find(quietly("ATRV"))?.groupValues?.get(1)?.toDoubleOrNull()?.takeIf { it in 5.0..18.0 }

    /** patient: the unit should be there, so ask twice before believing it is not. */
    suspend fun request(tx: String, rx: String, payload: String, timeoutMs: Long = 2500, patient: Boolean = false): ObdReply {
        var reply = once(tx, rx, payload, timeoutMs)
        if (reply is ObdReply.Failed) { delay(SETTLE_MS); reply = once(tx, rx, payload, timeoutMs) }
        if (reply == ObdReply.Pending || reply == ObdReply.Silent && (patient || tx in alive)) {
            // The adapter guesses how long to wait from earlier replies, and a slower unit then seems silent.
            val before = window
            setup("ATAT0"); replyWindow(if (reply == ObdReply.Pending) 1020 else maxOf(before, NORMAL_WINDOW))
            reply = once(tx, rx, payload, timeoutMs + 1500)
            setup("ATAT1"); replyWindow(before)
        }
        if (reply == ObdReply.Incomplete) reply = complete(tx, rx, payload, timeoutMs + 1500)
        if (reply is ObdReply.Data || reply is ObdReply.Refused) alive += tx
        return if (reply == ObdReply.Pending) ObdReply.Incomplete else reply
    }

    /** Part of a long reply went missing. Slow the car down first; if the adapter cannot even ask for the rest, ask for it. */
    private suspend fun complete(tx: String, rx: String, payload: String, timeoutMs: Long): ObdReply {
        var reply: ObdReply = ObdReply.Incomplete
        while (flowControl && !onlyFirstFrame(rx)) {
            // Keep the slower pace for the rest of the connection.
            val slower = GAPS.firstOrNull { it > gapMs }
            if (slower != null) { gapMs = slower; setup("ATFCSD3000" + hex(slower)) }
            reply = once(tx, rx, payload, timeoutMs)
            if (reply != ObdReply.Incomplete || slower == null) break
        }
        return if (reply == ObdReply.Incomplete && onlyFirstFrame(rx)) byHand(tx, rx, payload, timeoutMs) else reply
    }

    private fun onlyFirstFrame(rx: String) = lastRaw.split('\r', '\n').map { it.replace(" ", "").uppercase() }
        .filter { it.startsWith(rx) && it.length > 3 }.let { l -> l.any { it[3] == '1' } && l.none { it[3] == '2' } }

    /** For adapters that do not let the app set up flow control: sends the "go on" frame as a request of its own. */
    private suspend fun byHand(tx: String, rx: String, payload: String, timeoutMs: Long): ObdReply {
        if (payload.length > 14 || !address(tx, rx) || !setup("ATCAF0")) return ObdReply.Incomplete
        val question = (hex(payload.length / 2) + payload).padEnd(16, '0')
        // The last digit means "one reply is enough": the car waits only a second for the "go on".
        var first = ask(question + "1", timeoutMs)
        if ("?" in first) first = ask(question, timeoutMs)
        val rest = ask("300005".padEnd(16, '0'), timeoutMs)
        setup("ATCAF1")
        return parse(first + "\r" + rest, rx, payload)
    }

    private suspend fun once(tx: String, rx: String, payload: String, timeoutMs: Long): ObdReply {
        if (!address(tx, rx)) return ObdReply.Failed("ADDRESS")
        var raw = ask(payload, timeoutMs)
        if (RESTARTED.any { it in raw.uppercase() }) {
            // The supply dipped and the adapter started afresh with all settings lost.
            val before = window
            initialize(); replyWindow(before)
            if (!address(tx, rx)) return ObdReply.Failed("ADDRESS")
            raw = ask(payload, timeoutMs)
        }
        lastRaw = raw
        return parse(raw, rx, payload)
    }

    /** One stuck reply must not end a whole check: get back in step with the adapter and treat the unit as silent. */
    private suspend fun ask(payload: String, timeoutMs: Long): String = try {
        send(payload, timeoutMs)
    } catch (e: AdapterTimeout) {
        resync()
        "NO DATA"
    }

    /** After a missed reply the next answers could belong to earlier questions. */
    private suspend fun resync() {
        repeat(3) {
            try { send("ATI", 1500); delay(SETTLE_MS); return } catch (e: AdapterTimeout) { /* once more */ }
        }
        throw IOException("The adapter stopped answering")
    }

    /** A setting counts only when the adapter says OK. */
    private suspend fun setup(command: String): Boolean {
        repeat(2) { if (quietly(command).contains("OK", ignoreCase = true)) return true }
        return false
    }

    private suspend fun quietly(command: String): String =
        try { send(command) } catch (e: AdapterTimeout) { resync(); "" }

    /** How long the adapter waits for a control unit before giving up. */
    suspend fun replyWindow(ms: Int) {
        if (window != ms && setup("ATST" + hex((ms / 4).coerceIn(1, 255)))) window = ms
    }

    /** Never ask unless the adapter confirmed whom it is asking: a clear request must not reach another unit. */
    private suspend fun address(tx: String, rx: String): Boolean {
        if (this.tx != tx) {
            this.tx = ""
            if (!setup("ATSH$tx")) return false
            if (flowControl && !setup("ATFCSH$tx")) { flowControl = false; setup("ATFCSM0") }
            this.tx = tx
        }
        if (this.rx != rx) {
            this.rx = ""
            if (!setup("ATCRA$rx")) { setup("ATCF$rx"); setup("ATCM7FF") }
            this.rx = rx
        }
        return true
    }

    /** Listens without sending anything and returns the message numbers from x00 to xFF in use, or null if the adapter cannot. */
    suspend fun idsInUse(group: Char, ms: Long = 1200): Set<String>? {
        rx = ""
        if (!setup("ATCF${group}00") || !setup("ATCM700")) return null
        val raw = transport.listen("ATMA", ms)
        if (logging) log.addLast(RawExchange(clock(), "", "ATMA", raw.take(400)))
        resync()
        if ("?" in raw) return null
        return raw.uppercase().split('\r', '\n').map { it.replace(" ", "").replace(">", "") }
            .filter { it.length >= 5 && it[0] == group && it.take(5).all { c -> c in '0'..'9' || c in 'A'..'F' } }.map { it.take(3) }.toSet()
    }

    private suspend fun send(command: String, timeoutMs: Long = 1500): String {
        val reply = transport.exchange(command, timeoutMs).replace("\u0000", "").replace(">", "").trim()
        if (logging) {
            log.addLast(RawExchange(clock(), tx, command, reply))
            if (log.size > 4000) log.removeFirst()
        }
        return reply
    }

    fun close() = transport.close()

    companion object {
        private const val NORMAL_WINDOW = 400
        private const val SETTLE_MS = 100L
        private val GAPS = listOf(10, 25)
        private val RESTARTED = listOf("ELM327", "LV RESET")

        /** How many bytes of the request come back at the start of a good answer. */
        private fun echoed(payload: String) = when (payload.take(2)) { "01", "09", "19", "21" -> 1; "22" -> 2; else -> 0 }

        /** Rebuilds an ISO-TP message from adapter lines such as "76221240F88030C6E52". */
        fun parse(raw: String, rx: String, payload: String): ObdReply {
            val service = payload.take(2).toInt(16)
            val echo = payload.drop(2).chunked(2).take(echoed(payload)).map { it.toInt(16) }
            var total = 0
            var next = 1
            var message: ArrayList<Int>? = null
            var waiting = false
            var refused: Int? = null
            var failure: String? = null

            fun finish(bytes: List<Int>): ObdReply? = when {
                bytes.size >= 3 && bytes[0] == 0x7F && bytes[1] == service ->
                    if (bytes[2] == 0x78) { waiting = true; null } else { refused = bytes[2]; null }
                // An answer to the previous question, arriving late, must not be taken for this one.
                bytes.firstOrNull() == service + 0x40 && bytes.drop(1).take(echo.size) == echo -> ObdReply.Data(bytes.toIntArray())
                else -> null
            }

            for (line in raw.split('\r', '\n')) {
                val text = line.trim().uppercase()
                val hex = text.replace(" ", "")
                if (hex.isEmpty() || hex == payload.uppercase()) continue
                if (!hex.all { it in '0'..'9' || it in 'A'..'F' } || hex.length < 5) {
                    if (text != "SEARCHING...") failure = text
                    continue
                }
                if (hex.length % 2 == 0 || hex.take(3) != rx.uppercase()) continue
                val b = hex.drop(3).chunked(2).map { it.toInt(16) }
                when (b[0] shr 4) {
                    0 -> {
                        val n = b[0] and 0x0F
                        if (n in 1..(b.size - 1)) finish(b.subList(1, n + 1))?.let { return it }
                    }
                    1 -> if (b.size >= 3) {
                        total = ((b[0] and 0x0F) shl 8) or b[1]
                        message = ArrayList(b.drop(2))
                        next = 1
                    }
                    2 -> message?.let { m ->
                        if (b[0] and 0x0F != next) return ObdReply.Incomplete
                        next = (next + 1) and 0x0F
                        m.addAll(b.drop(1))
                        if (m.size >= total) finish(m.subList(0, total))?.let { return it }
                    }
                }
            }
            refused?.let { return ObdReply.Refused(it) }
            if (message != null && message.size < total) return ObdReply.Incomplete
            val f = failure ?: return if (waiting) ObdReply.Pending else ObdReply.Silent
            return if (f.contains("NO DATA")) (if (waiting) ObdReply.Pending else ObdReply.Silent) else ObdReply.Failed(f)
        }
    }
}
