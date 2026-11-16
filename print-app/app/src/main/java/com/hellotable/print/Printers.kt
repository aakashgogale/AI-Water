package com.hellotable.print

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Serial Port Profile: what almost every Bluetooth receipt printer speaks. */
private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

object Printers {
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

    private fun adapter(context: Context): BluetoothAdapter? =
        (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    @SuppressLint("MissingPermission")
    private fun sendBluetooth(context: Context, mac: String, data: ByteArray) {
        val bt = adapter(context) ?: throw IllegalStateException("This tablet has no Bluetooth")
        if (!bt.isEnabled) throw IllegalStateException("Bluetooth is off")
        if (!BluetoothAdapter.checkBluetoothAddress(mac)) throw IllegalStateException("Bad Bluetooth address $mac")
        val device = bt.getRemoteDevice(mac)
        runCatching { bt.cancelDiscovery() }
        var socket: BluetoothSocket? = null
        try {
            val secure = device.createRfcommSocketToServiceRecord(SPP_UUID)
            socket = try {
                secure.also { it.connect() }
            } catch (first: Exception) {
                runCatching { secure.close() }
                // Many cheap printers only accept an insecure link.
                device.createInsecureRfcommSocketToServiceRecord(SPP_UUID).also { it.connect() }
            }
            val out = socket!!.outputStream
            var off = 0
            while (off < data.size) { // small chunks: Bluetooth printers have tiny buffers
                val end = minOf(off + 1024, data.size)
                out.write(data, off, end - off)
                out.flush()
                off = end
                Thread.sleep(20)
            }
            Thread.sleep(500)
        } catch (e: SecurityException) {
            throw IllegalStateException("Allow the Nearby devices permission for HelloTable Print")
        } catch (e: Exception) {
            throw IllegalStateException("Bluetooth printer $mac didn't connect: ${e.message}. Is it on and paired?")
        } finally {
            runCatching { socket?.close() }
        }
    }

    /** Paired Bluetooth printers and LAN devices answering on port 9100. */
    @SuppressLint("MissingPermission")
    fun discover(context: Context): JSONArray {
        val out = JSONArray()
        runCatching {
            adapter(context)?.bondedDevices?.forEach { d ->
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
