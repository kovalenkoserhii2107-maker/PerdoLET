package app.perdolet.link

import app.perdolet.core.IOException
import app.perdolet.core.ObdTransport

enum class LinkProblem { WIFI_OFF, NO_ADAPTER, NO_REPLY, ASLEEP, MOVING, LOST, BROWSER }

class LinkException(val problem: LinkProblem) : IOException(problem.name)

/** The way to the adapter. A browser has none. */
interface AdapterLink {
    suspend fun open(host: String, port: Int, mayAsk: Boolean): ObdTransport
    fun release()
}
