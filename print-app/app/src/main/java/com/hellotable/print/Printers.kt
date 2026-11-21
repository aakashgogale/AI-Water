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

/** Serial Port Profile: what almost every Bluetooth receipt printer speaks. */
private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

/** Give up on a Bluetooth connect after this long. Android's own limit is 12-15 s per try, which made KOTs wait. */
private const val BT_CONNECT_TIMEOUT_MS = 6_000L

/** An open Bluetooth link is kept this long after a print, so the next KOT skips the 1-3 s connect. */
private const val BT_IDLE_MS = 30_000L

object Printers {
    private const val TAG = "HelloTablePrint"
    private val locks = mutableMapOf<String, Any>()

    private fun lockFor(key: String) = synchronized(locks) { locks.getOrPut(key) { Any() } }

    /** Sends raw ESC/POS bytes to the printer described by the backend's transport object. */
    fun send(context: Context, transport: JSONObject, data: ByteArray) {
        when (val type = transport.optString("type")) {
            "tcp" -> {
                val host = transport.optString("address")
                val port = transport.optInt("port", 9100).takeIf { it > 0 } ?: 9100
                synchronized(lockFor("tcp:$host:$port")) { sendTcp(host, port, data) }
            }
            "bluetooth", "com" -> {
                val mac = transport.optString("address").uppercase()
                synchronized(lockFor("bt:$mac")) { sendBluetooth(context, mac, data) }
            }
            else -> throw IllegalStateException("A tablet can't print over \"$type\". Use Wi-Fi/LAN or Bluetooth.")
        }
    }

    private fun sendTcp(host: String, port: Int, data: ByteArray) {
        Socket().use { s ->
            try {
                s.connect(InetSocketAddress(host, port), 5000)
            } catch (e: Exception) {
                throw IllegalStateException("Printer at $host:$port is not reachable (${e.message})")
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
    private fun sendBluetooth(context: Context, mac: String, data: ByteArray) {
        val bt = adapter(context) ?: throw IllegalStateException("This tablet has no Bluetooth")
        if (!bt.isEnabled) {
            synchronized(links) { links.remove(mac) }?.let { runCatching { it.socket.close() } }
            throw IllegalStateException("Bluetooth is off")
        }
        if (!BluetoothAdapter.checkBluetoothAddress(mac)) throw IllegalStateException("Bad Bluetooth address $mac")

        // 1. Reuse the link from the last KOT if it's still up: no connect at all.
        val cached = synchronized(links) { links[mac] }
        if (cached != null) {
            if (cached.socket.isConnected && System.currentTimeMillis() - cached.lastUsed < BT_IDLE_MS) {
                try {
                    write(cached.socket, data)
                    cached.lastUsed = System.currentTimeMillis()
                    return
                } catch (e: IOException) {
                    Log.i(TAG, "kept link to $mac dropped (${e.message}); connecting again")
                }
            }
            // Close it right away: many printers take only one link, so the new connect would be refused.
            synchronized(links) { links.remove(mac) }
            runCatching { cached.socket.close() }
        }

        // 2. Connect, print, and keep the link open for the next KOT.
        val socket = try {
            connect(context, bt, mac)
        } catch (e: SecurityException) {
            throw IllegalStateException("Allow the Nearby devices permission for HelloTable Print")
        }
        try {
            write(socket, data)
        } catch (e: Exception) {
            runCatching { socket.close() }
            throw IllegalStateException("Bluetooth printer $mac stopped mid-print: ${e.message}. Is it on and has paper?")
        }
        synchronized(links) { links[mac] = BtLink(socket, System.currentTimeMillis()) }
    }

    /**
     * Opens an RFCOMM link. Most cheap thermal printers only accept an *insecure* link, and the secure attempt
     * hangs until Android gives up (12-15 s). So: try the mode that worked last time for this printer first
     * (insecure for a new one), cap each try at [BT_CONNECT_TIMEOUT_MS], and skip the second mode when the
     * printer didn't answer at all (it's off or out of range, so the other mode won't help either).
     */
    @SuppressLint("MissingPermission")
    private fun connect(context: Context, bt: BluetoothAdapter, mac: String): BluetoothSocket {
        val device = bt.getRemoteDevice(mac)
        runCatching { bt.cancelDiscovery() } // a running scan slows connects down
        val prefs = context.getSharedPreferences("hellotable_bt", Context.MODE_PRIVATE)
        val secureFirst = prefs.getString(mac, "insecure") == "secure"
        var lastError: Exception? = null
        for (secure in listOf(secureFirst, !secureFirst)) {
            val socket = if (secure) device.createRfcommSocketToServiceRecord(SPP_UUID)
                         else device.createInsecureRfcommSocketToServiceRecord(SPP_UUID)
            val started = System.currentTimeMillis()
            try {
                connectWithTimeout(socket)
                Log.i(TAG, "connected to $mac (${if (secure) "secure" else "insecure"}) in ${System.currentTimeMillis() - started} ms")
                prefs.edit().putString(mac, if (secure) "secure" else "insecure").apply()
                return socket
            } catch (e: ConnectTimeout) {
                runCatching { socket.close() }
                throw IllegalStateException("Bluetooth printer $mac didn't answer in ${BT_CONNECT_TIMEOUT_MS / 1000} s. Is it on, in range, and paired?")
            } catch (e: IOException) {
                runCatching { socket.close() }
                lastError = e
                Log.i(TAG, "${if (secure) "secure" else "insecure"} connect to $mac failed after ${System.currentTimeMillis() - started} ms: ${e.message}")
            }
        }
        throw IllegalStateException("Bluetooth printer $mac didn't connect: ${lastError?.message}. Is it on and paired?")
    }

    private class ConnectTimeout : IOException("timed out")

    /** BluetoothSocket.connect() has no timeout of its own: closing the socket from another thread ends it. */
    private fun connectWithTimeout(socket: BluetoothSocket) {
        val timedOut = AtomicBoolean(false)
        val timer = watchdog.schedule({ timedOut.set(true); runCatching { socket.close() } }, BT_CONNECT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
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

    /** Closes links nobody has printed on for a while, so the printer stays free for other devices. */
    fun closeIdle() {
        val now = System.currentTimeMillis()
        val idle = synchronized(links) { links.filterValues { now - it.lastUsed >= BT_IDLE_MS }.keys.toList() }
        idle.forEach { mac -> synchronized(lockFor("bt:$mac")) { if (synchronized(links) { links[mac] }?.let { now - it.lastUsed >= BT_IDLE_MS } == true) drop(mac) } }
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
