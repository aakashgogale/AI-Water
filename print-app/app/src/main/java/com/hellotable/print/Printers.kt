package com.hellotable.print

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/** Serial Port Profile: what almost every Bluetooth receipt printer speaks. */
private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

/**
 * Give up on one Bluetooth connect after this long. A printer waking from sleep can take 6-10 s to answer
 * the first connect, so a shorter cap failed KOTs that would have printed.
 */
private const val BT_CONNECT_TIMEOUT_MS = 10_000L

/**
 * An open Bluetooth link is kept this long after a print, so the next KOT skips the connect: 1-3 s normally,
 * and up to 20 s when the printer has dozed off. 30 s (1.0.2) dropped the link between almost every pair of
 * KOTs in a normal service; 5 minutes keeps it through a busy period and still frees the printer in a lull.
 */
private const val BT_IDLE_MS = 5 * 60_000L

/**
 * All tries for one KOT finish within this time, so the failure reaches the server well before it
 * gives up waiting for the device (45 s).
 */
private const val SEND_BUDGET_MS = 25_000L

/** Pause before connecting again: a printer that just woke up, or is still freeing the old link, is ready by then. */
private const val RETRY_PAUSE_MS = 1_500L

/** The printer couldn't be reached at all (nothing was sent), so trying again can't print a ticket twice. */
class PrinterUnreachable(message: String) : IllegalStateException(message)

object Printers {
    private const val TAG = "HelloTablePrint"
    private val locks = mutableMapOf<String, ReentrantLock>()

    private fun lockFor(key: String) = synchronized(locks) { locks.getOrPut(key) { ReentrantLock() } }

    /** Sends raw ESC/POS bytes to the printer described by the backend's transport object. */
    /**
     * [shared]: the printer is also used by another POS (e.g. Petpooja) over Bluetooth. It accepts one link at a
     * time, so the link is let go right after the ticket instead of being kept for the next one.
     */
    fun send(context: Context, transport: JSONObject, data: ByteArray, shared: Boolean = false) {
        val deadline = System.currentTimeMillis() + SEND_BUDGET_MS
        when (val type = transport.optString("type")) {
            "tcp" -> {
                val host = transport.optString("address")
                val port = transport.optInt("port", 9100).takeIf { it > 0 } ?: 9100
                lockFor("tcp:$host:$port").withLock { retryOnce(deadline) { sendTcp(host, port, data) } }
            }
            "bluetooth", "com" -> {
                val mac = transport.optString("address").uppercase()
                lockFor("bt:$mac").withLock { retryOnce(deadline) { sendBluetooth(context, mac, data, deadline, shared) } }
            }
            else -> throw IllegalStateException("A tablet can't print over \"$type\". Use Wi-Fi/LAN or Bluetooth.")
        }
    }

    /**
     * A printer that didn't answer gets a second try right here, after a short pause. The first connect
     * often wakes a sleeping printer, and the second one works. Without this the KOT waits for the server's retry.
     */
    private fun retryOnce(deadline: Long, attempt: () -> Unit) {
        try {
            attempt()
        } catch (e: PrinterUnreachable) {
            if (deadline - System.currentTimeMillis() < RETRY_PAUSE_MS + 3_000) throw e
            Log.i(TAG, "${e.message} Trying once more.")
            Thread.sleep(RETRY_PAUSE_MS)
            attempt()
        }
    }

    private fun sendTcp(host: String, port: Int, data: ByteArray) {
        Socket().use { s ->
            try {
                s.connect(InetSocketAddress(host, port), 5000)
            } catch (e: Exception) {
                throw PrinterUnreachable("Printer at $host:$port is not reachable (${e.message}).")
            }
            s.soTimeout = 20000
            s.getOutputStream().apply { write(data); flush() }
            Thread.sleep(300) // let the printer drain its buffer before closing
        }
    }

    // ------------------------------------------------------------------ Bluetooth

    private class BtLink(val socket: BluetoothSocket, @Volatile var lastUsed: Long)

    /** Open links by printer MAC. Each MAC is only used under its own lock, so a link is never shared mid-print. */
    private val links = mutableMapOf<String, BtLink>()

    private val watchdog = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "bt-connect-timeout").apply { isDaemon = true } }

    private fun adapter(context: Context): BluetoothAdapter? =
        (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    @SuppressLint("MissingPermission")
    private fun sendBluetooth(context: Context, mac: String, data: ByteArray, deadline: Long, shared: Boolean) {
        val bt = adapter(context) ?: throw IllegalStateException("This tablet has no Bluetooth")
        if (!bt.isEnabled) {
            synchronized(links) { links.remove(mac) }?.let { runCatching { it.socket.close() } }
            throw IllegalStateException("Bluetooth is off")
        }
        if (!BluetoothAdapter.checkBluetoothAddress(mac)) throw IllegalStateException("Bad Bluetooth address $mac")

        // 1. Reuse the link from the last KOT if it's still up: no connect at all.
        val cached = synchronized(links) { links[mac] }
        if (cached != null) {
            // A shared printer never reuses a kept link (one may be left from before it was marked shared).
            if (!shared && cached.socket.isConnected && System.currentTimeMillis() - cached.lastUsed < BT_IDLE_MS) {
                try {
                    write(cached.socket, data)
                    cached.lastUsed = System.currentTimeMillis()
                    return
                } catch (e: IOException) {
                    Log.i(TAG, "kept link to $mac dropped (${e.message}); connecting again")
                }
            }
            // Close it first: many printers take only one link, so the new connect would be refused. Then give
            // the printer a moment to free that link, or it turns the new connect away.
            synchronized(links) { links.remove(mac) }
            runCatching { cached.socket.close() }
            Thread.sleep(800)
        }

        // 2. Connect, print, and keep the link open for the next KOT (or let it go at once if the printer is shared).
        val socket = try {
            connect(context, bt, mac, deadline)
        } catch (e: SecurityException) {
            throw IllegalStateException("Allow the Nearby devices permission for HelloTable Print")
        }
        try {
            write(socket, data)
        } catch (e: Exception) {
            runCatching { socket.close() }
            throw IllegalStateException("Bluetooth printer $mac stopped mid-print: ${e.message}. Is it on and has paper?")
        }
        if (shared) {
            release(socket, data.size)
        } else {
            synchronized(links) { links[mac] = BtLink(socket, System.currentTimeMillis()) }
        }
    }

    /**
     * Closes a link once the printer has had time to receive the ticket: closing at once can cut off the end of
     * it on some printers. Bluetooth serial moves roughly 10 KB a second, so the wait grows with the ticket.
     * It happens before the printer's lock is released, so the other POS can connect as soon as we return.
     */
    private fun release(socket: BluetoothSocket, bytes: Int) {
        runCatching { Thread.sleep((400L + bytes / 10).coerceAtMost(3_000L)) }
        runCatching { socket.close() }
    }

    /**
     * Opens an RFCOMM link. Most cheap thermal printers only accept an *insecure* link, and the secure attempt
     * hangs until Android gives up (12-15 s). So: try the mode that worked last time for this printer first
     * (insecure for a new one) and cap each try at [BT_CONNECT_TIMEOUT_MS]. When a printer whose mode we
     * already know doesn't answer, it's off or out of range, and the other mode won't help: skip it.
     */
    @SuppressLint("MissingPermission")
    private fun connect(context: Context, bt: BluetoothAdapter, mac: String, deadline: Long): BluetoothSocket {
        val device = bt.getRemoteDevice(mac)
        runCatching { bt.cancelDiscovery() } // a running scan slows connects down
        val prefs = context.getSharedPreferences("hellotable_bt", Context.MODE_PRIVATE)
        val known = prefs.getString(mac, null)
        val secureFirst = known == "secure"
        var lastError: Exception? = null
        for (secure in listOf(secureFirst, !secureFirst)) {
            val budget = minOf(BT_CONNECT_TIMEOUT_MS, deadline - System.currentTimeMillis())
            if (budget < 2_000) break
            val socket = if (secure) device.createRfcommSocketToServiceRecord(SPP_UUID)
                         else device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
            val started = System.currentTimeMillis()
            try {
                connectWithTimeout(socket, budget)
                Log.i(TAG, "connected to $mac (${if (secure) "secure" else "insecure"}) in ${System.currentTimeMillis() - started} ms")
                prefs.edit().putString(mac, if (secure) "secure" else "insecure").apply()
                return socket
            } catch (e: ConnectTimeout) {
                runCatching { socket.close() }
                lastError = e
                Log.i(TAG, "${if (secure) "secure" else "insecure"} connect to $mac got no answer in $budget ms")
                if (known != null) break
            } catch (e: IOException) {
                runCatching { socket.close() }
                lastError = e
                Log.i(TAG, "${if (secure) "secure" else "insecure"} connect to $mac failed after ${System.currentTimeMillis() - started} ms: ${e.message}")
            }
        }
        if (lastError is ConnectTimeout || lastError == null) {
            throw PrinterUnreachable("Bluetooth printer $mac didn't answer. Is it on, in range, and paired?")
        }
        throw PrinterUnreachable("Bluetooth printer $mac didn't connect: ${lastError.message}. Is it on and paired?")
    }

    private class ConnectTimeout : IOException("timed out")

    /** BluetoothSocket.connect() has no timeout of its own: closing the socket from another thread ends it. */
    private fun connectWithTimeout(socket: BluetoothSocket, timeoutMs: Long) {
        val timedOut = AtomicBoolean(false)
        val timer = watchdog.schedule({ timedOut.set(true); runCatching { socket.close() } }, timeoutMs, TimeUnit.MILLISECONDS)
        try {
            socket.connect()
        } catch (e: IOException) {
            if (timedOut.get()) throw ConnectTimeout()
            throw e
        } finally {
            timer.cancel(false)
        }
        if (timedOut.get()) throw ConnectTimeout()
    }

    private fun write(socket: BluetoothSocket, data: ByteArray) {
        val out = socket.outputStream
        var off = 0
        while (off < data.size) { // small chunks: Bluetooth printers have tiny buffers
            val end = minOf(off + 1024, data.size)
            out.write(data, off, end - off)
            out.flush()
            off = end
            if (off < data.size) Thread.sleep(20)
        }
    }

    /** Closes the kept link to one printer (it disconnected, or Bluetooth went off). */
    fun drop(mac: String) {
        val link = synchronized(links) { links.remove(mac.uppercase()) } ?: return
        // Let the printer finish what it was sent before the link goes.
        Thread { runCatching { Thread.sleep(500); link.socket.close() } }.start()
    }

    /**
     * Closes links nobody has printed on for a while, so the printer stays free for other devices.
     * Runs on the main loop: a printer busy printing (or retrying, up to 25 s) is skipped, never waited for,
     * so it can't hold up fetching KOTs for the other printers.
     */
    fun closeIdle() {
        val now = System.currentTimeMillis()
        val idle = synchronized(links) { links.filterValues { now - it.lastUsed >= BT_IDLE_MS }.keys.toList() }
        idle.forEach { mac ->
            val lock = lockFor("bt:$mac")
            if (!lock.tryLock()) return@forEach // printing right now: the link is in use, not idle
            try {
                if (synchronized(links) { links[mac] }?.let { now - it.lastUsed >= BT_IDLE_MS } == true) drop(mac)
            } finally {
                lock.unlock()
            }
        }
    }

    fun dropAll() = synchronized(links) { links.keys.toList() }.forEach { drop(it) }

    // ------------------------------------------------------------------ discovery

    /** Paired Bluetooth printers and LAN devices answering on port 9100. */
    @SuppressLint("MissingPermission")
    fun discover(context: Context): JSONArray {
        val out = JSONArray()
        runCatching {
            adapter(context)?.bondedDevices?.forEach { d: BluetoothDevice ->
                out.put(JSONObject().put("type", "bluetooth").put("name", d.name ?: d.address).put("address", d.address))
            }
        }
        scanLan().forEach { ip -> out.put(JSONObject().put("type", "tcp").put("name", "Network printer $ip").put("address", ip).put("port", 9100)) }
        return out
    }

    private fun scanLan(): List<String> {
        val prefixes = NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.toList() }
            .filterIsInstance<Inet4Address>()
            .filter { it.isSiteLocalAddress }
            .map { it.hostAddress!!.substringBeforeLast('.') }
            .distinct()
        val pool = Executors.newFixedThreadPool(48)
        val found = java.util.Collections.synchronizedList(mutableListOf<String>())
        for (prefix in prefixes) for (i in 1..254) {
            val ip = "$prefix.$i"
            pool.execute {
                runCatching { Socket().use { it.connect(InetSocketAddress(ip, 9100), 400); found.add(ip) } }
            }
        }
        pool.shutdown()
        pool.awaitTermination(30, TimeUnit.SECONDS)
        return found.sorted()
    }

    /** A short test slip, so staff can check a printer before adding it in the panel. */
    fun testSlip(): ByteArray {
        val s = "\u001b@\u001ba\u0001\u001d!\u0011HelloTable\n\u001d!\u0000Tablet print test\n\n\u001ba\u0000" +
            "If you can read this, the tablet can reach\nthis printer. Add it in the panel under\nPrinters.\n\u001bd\u0003\u001dVB0"
        return s.toByteArray(Charsets.ISO_8859_1)
    }
}
