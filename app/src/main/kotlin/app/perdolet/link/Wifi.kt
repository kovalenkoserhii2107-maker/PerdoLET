package app.perdolet.link

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.os.PatternMatcher
import app.perdolet.core.AdapterTimeout
import app.perdolet.core.ObdTransport
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import kotlin.coroutines.resume

enum class LinkProblem { WIFI_OFF, NO_ADAPTER, NO_REPLY, ASLEEP, MOVING, LOST }

class LinkException(val problem: LinkProblem) : IOException(problem.name)

/** A plain TCP connection to the adapter, tied to the adapter's Wi-Fi so mobile internet keeps working. */
class TcpTransport(private val socket: Socket) : ObdTransport {
    override suspend fun exchange(command: String, timeoutMs: Long): String = withContext(Dispatchers.IO) {
        val input = socket.getInputStream()
        while (input.available() > 0) input.read() // leftovers of a late reply
        socket.getOutputStream().apply { write("$command\r".toByteArray(Charsets.US_ASCII)); flush() }
        val out = StringBuilder()
        val deadline = System.nanoTime() + timeoutMs * 1_000_000
        while (true) {
            val left = (deadline - System.nanoTime()) / 1_000_000
            if (left <= 0) throw AdapterTimeout(command)
            socket.soTimeout = left.toInt().coerceAtLeast(1)
            val b = try { input.read() } catch (e: SocketTimeoutException) { throw AdapterTimeout(command) }
            if (b < 0) throw IOException("Adapter closed the connection")
            if (b == '>'.code) return@withContext out.toString()
            if (b != 0) out.append(b.toChar())
        }
        @Suppress("UNREACHABLE_CODE") ""
    }

    override fun close() { runCatching { socket.close() } }
}

class WifiAdapter(context: Context) {
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val wifi = context.applicationContext.getSystemService(WifiManager::class.java)

    /** First the Wi-Fi the phone is already on, then the system's own "connect to device" window. */
    suspend fun open(host: String, port: Int, mayAsk: Boolean): ObdTransport {
        if (!wifi.isWifiEnabled) throw LinkException(LinkProblem.WIFI_OFF)
        for (n in currentWifi()) connect(n, host, port)?.let { s -> if (held == null) hold(); return TcpTransport(s) }
        // A window in the middle of a drive would only distract.
        if (!mayAsk) throw LinkException(LinkProblem.NO_ADAPTER)
        val network = withTimeoutOrNull(60_000) { askForNetwork() } ?: throw LinkException(LinkProblem.NO_ADAPTER)
        connect(network, host, port)?.let { return TcpTransport(it) }
        throw LinkException(LinkProblem.NO_REPLY)
    }

    private var held: ConnectivityManager.NetworkCallback? = null

    /** Lets the phone go back to its usual Wi-Fi. */
    fun release() { held?.let { runCatching { connectivity.unregisterNetworkCallback(it) } }; held = null }

    @Suppress("DEPRECATION")
    private fun currentWifi(): List<Network> = connectivity.allNetworks.filter {
        connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    }

    private suspend fun connect(network: Network, host: String, port: Int): Socket? = withContext(Dispatchers.IO) {
        val gateway = connectivity.getLinkProperties(network)?.routes?.firstOrNull { it.isDefaultRoute }?.gateway?.hostAddress
        val places = listOfNotNull(host to port, gateway?.takeIf { it != host && it.contains('.') }?.let { it to port }).distinct()
        places.firstNotNullOfOrNull { (h, p) ->
            val s = network.socketFactory.createSocket()
            try { s.tcpNoDelay = true; s.connect(InetSocketAddress(h, p), 2500); s } catch (e: IOException) { runCatching { s.close() }; null }
        }
    }

    /** An adapter's Wi-Fi has no internet. Asking for it explicitly stops Android from dropping it. */
    private fun hold() {
        val request = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build()
        val callback = object : ConnectivityManager.NetworkCallback() {}
        try { connectivity.requestNetwork(request, callback); held = callback } catch (e: RuntimeException) { /* works without it on most phones */ }
    }

    private suspend fun askForNetwork(): Network? = suspendCancellableCoroutine { c ->
        release()
        val specifier = WifiNetworkSpecifier.Builder().setSsidPattern(PatternMatcher(".*OBD.*", PatternMatcher.PATTERN_SIMPLE_GLOB)).build()
        val request = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).setNetworkSpecifier(specifier).build()
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { if (c.isActive) c.resume(network) }
            override fun onUnavailable() { if (c.isActive) c.resume(null) }
        }
        held = callback
        c.invokeOnCancellation { release() }
        try { connectivity.requestNetwork(request, callback, 45_000) } catch (e: RuntimeException) { held = null; if (c.isActive) c.resume(null) }
    }
}
