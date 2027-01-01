package app.perdolet.core

import java.io.IOException

/** One question, one answer: sends a line to the adapter and returns everything up to the '>' prompt. */
interface ObdTransport {
    suspend fun exchange(command: String, timeoutMs: Long): String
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
    data class Failed(val text: String) : ObdReply
}

data class AdapterInfo(val name: String, val version: String, val flowControl: Boolean, val protocol: String = "")

/** Talks to an ELM327-compatible adapter on the car's 11-bit 500 kbit/s CAN bus. */
class Elm327(private val transport: ObdTransport, private val clock: () -> Long = System::currentTimeMillis) {
    val log = ArrayDeque<RawExchange>()
    var logging = true
    var info: AdapterInfo? = null
        private set

    private var tx = ""
    private var rx = ""
    private var flowControl = true
    private var gapMs = 0

    suspend fun initialize(): AdapterInfo {
        val banner = send("ATZ", 4000)
        send("ATE0"); send("ATL0"); send("ATS0"); send("ATH1"); send("ATCAF1"); send("ATAL")
        val protocol = send("ATSP6")
        send("ATAT1"); send("ATST64")
        val version = send("ATI").ifBlank { banner }
        flowControl = listOf("ATFCSH7E0", "ATFCSD300000", "ATFCSM1").all { accepted(send(it)) }
        if (!flowControl) send("ATFCSM0")
        tx = ""; rx = ""; gapMs = 0
        return AdapterInfo(banner.lines().lastOrNull { it.isNotBlank() }?.trim().orEmpty().ifEmpty { "ELM327" }, version.trim(), flowControl, if (accepted(protocol)) "CAN 11/500" else protocol)
            .also { info = it }
    }

    /** Voltage at the diagnostic socket, measured by the adapter itself. Works with the car asleep. */
    suspend fun socketVoltage(): Double? =
        Regex("""(\d{1,2}\.\d)\s*V?""").find(send("ATRV"))?.groupValues?.get(1)?.toDoubleOrNull()?.takeIf { it in 5.0..18.0 }

    suspend fun request(tx: String, rx: String, payload: String, timeoutMs: Long = 2500): ObdReply {
        address(tx, rx)
        var reply = parse(ask(payload, timeoutMs), rx, payload)
        if (reply == ObdReply.Incomplete && flowControl && gapMs == 0) {
            // Ask the control unit to pause between frames so a slow adapter can keep up, and stay that way.
            gapMs = 10
            send("ATFCSD30000A")
            reply = parse(ask(payload, timeoutMs + 1500), rx, payload)
        }
        return reply
    }

    /** One stuck reply must not end a whole check: wake the adapter up and treat the unit as silent. */
    private suspend fun ask(payload: String, timeoutMs: Long): String = try {
        send(payload, timeoutMs)
    } catch (e: AdapterTimeout) {
        send("ATI", 3000)
        send("ATI", 3000)
        "NO DATA"
    }

    /** How long the adapter waits for a control unit before giving up. */
    suspend fun replyWindow(ms: Int) { send("ATST%02X".format((ms / 4).coerceIn(1, 255))) }

    private suspend fun address(tx: String, rx: String) {
        if (this.tx != tx) {
            send("ATSH$tx")
            if (flowControl) send("ATFCSH$tx")
            this.tx = tx
        }
        if (this.rx != rx) {
            send("ATCRA$rx")
            this.rx = rx
        }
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
        private fun accepted(reply: String) = reply.contains("OK", ignoreCase = true)

        /** Rebuilds an ISO-TP message from adapter lines such as "76221240F88030C6E52". */
        fun parse(raw: String, rx: String, payload: String): ObdReply {
            val service = payload.take(2).toInt(16)
            var total = 0
            var next = 1
            var message: ArrayList<Int>? = null
            var waiting = false
            var refused: Int? = null
            var failure: String? = null

            fun finish(bytes: List<Int>): ObdReply? = when {
                bytes.size >= 3 && bytes[0] == 0x7F && bytes[1] == service ->
                    if (bytes[2] == 0x78) { waiting = true; null } else { refused = bytes[2]; null }
                bytes.firstOrNull() == service + 0x40 -> ObdReply.Data(bytes.toIntArray())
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
            val f = failure ?: return if (waiting) ObdReply.Incomplete else ObdReply.Silent
            return if (f.contains("NO DATA")) ObdReply.Silent else ObdReply.Failed(f)
        }
    }
}
