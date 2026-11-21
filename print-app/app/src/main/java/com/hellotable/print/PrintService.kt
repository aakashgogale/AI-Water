package com.hellotable.print

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Base64
import android.util.Log
import androidx.core.content.IntentCompat
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Keeps running in the background (with a notification, so Android doesn't stop it):
 * a live connection for instant wake-ups, a 20-second poll as a safety net, and a heartbeat
 * that reports the printers this tablet can see.
 */
class PrintService : Service() {
    private val tag = "HelloTablePrint"
    private val wake = LinkedBlockingQueue<Unit>()
    @Volatile private var running = false
    private var worker: Thread? = null
    private var socket: WebSocket? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val statuses = mutableMapOf<String, JSONObject>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        startInForeground("Ready to print KOTs")
        if (!running) {
            running = true
            wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hellotable:print").apply { setReferenceCounted(false); acquire() }
            worker = Thread({ loop() }, "print-loop").apply { start() }
        }
        return START_STICKY
    }

    override fun onCreate() {
        super.onCreate()
        // A kept Bluetooth link must not outlive the connection: a KOT written into a dead link is lost.
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        registerReceiver(btReceiver, filter)
    }

    override fun onDestroy() {
        running = false
        socket?.close(1000, "stopping")
        worker?.interrupt()
        runCatching { unregisterReceiver(btReceiver) }
        Printers.dropAll()
        runCatching { wakeLock?.release() }
        super.onDestroy()
    }

    private val btReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
                    val device = IntentCompat.getParcelableExtra(intent, BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
                    device?.address?.let { Printers.drop(it) }
                }
                BluetoothAdapter.ACTION_STATE_CHANGED -> {
                    if (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1) != BluetoothAdapter.STATE_ON) Printers.dropAll()
                }
            }
        }
    }

    // Printer discovery scans the whole LAN (several seconds): it runs on its own thread so KOTs never wait for it.
    @Volatile private var discovered: JSONArray? = null
    @Volatile private var discovering = false

    private fun discoverInBackground() {
        discovering = true
        Thread({
            try {
                discovered = Printers.discover(this)
                wake.offer(Unit) // send the result with the next heartbeat right away
            } catch (e: Exception) {
                Log.w(tag, "discovery failed: ${e.message}")
            } finally {
                discovering = false
            }
        }, "printer-discovery").start()
    }

    private fun loop() {
        val prefs = Prefs(this)
        val api = Api(prefs.server, prefs.token)
        var lastDiscover = 0L
        var lastHeartbeat = 0L
        var lastSocketTry = 0L
        while (running) {
            try {
                val now = System.currentTimeMillis()
                if (socket == null && now - lastSocketTry > 15_000) {
                    lastSocketTry = now
                    openSocket(api)
                }
                if (now - lastDiscover > 5 * 60_000 && !discovering) {
                    lastDiscover = now
                    discoverInBackground()
                }
                if (now - lastHeartbeat > 20_000 || discovered != null) {
                    lastHeartbeat = now
                    val found = discovered
                    discovered = null
                    api.heartbeat(found, takeStatuses())
                }
                processJobs(api, prefs)
                Printers.closeIdle()
                wake.poll(20, TimeUnit.SECONDS) // a print.job event wakes us early
            } catch (e: UnpairedException) {
                prefs.clear()
                updateNotification("Removed in the panel. Open the app to connect again.")
                running = false
                stopSelf()
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                Log.w(tag, "loop error: ${e.message}")
                updateNotification("Can't reach the server. Retrying…")
                runCatching { Thread.sleep(10_000) }
            }
        }
    }

    private fun processJobs(api: Api, prefs: Prefs) {
        repeat(10) {
            val jobs = api.jobs()
            if (jobs.length() == 0) return
            for (i in 0 until jobs.length()) printJob(api, prefs, jobs.getJSONObject(i))
        }
    }

    private fun printJob(api: Api, prefs: Prefs, job: JSONObject) {
        val id = job.getString("id")
        if (prefs.printed().containsKey(id)) { runCatching { api.ack(id, true) }; return }
        val printer = job.optJSONObject("printer")
        if (printer == null) { runCatching { api.ack(id, false, "printer was removed") }; return }
        val printerId = printer.optString("id")
        try {
            val data = Base64.decode(job.getString("payload_b64"), Base64.DEFAULT)
            Printers.send(this, printer.getJSONObject("transport"), data)
            prefs.markPrinted(id)
            setStatus(printerId, "online", null)
            updateNotification("Printed ${job.optString("title")}")
            for (attempt in 1..3) { // the print happened: make sure the server hears it
                if (runCatching { api.ack(id, true) }.isSuccess) break
                Thread.sleep(1000L * attempt)
            }
        } catch (e: Exception) {
            Log.w(tag, "job $id failed: ${e.message}")
            setStatus(printerId, "error", e.message)
            updateNotification("Couldn't print: ${e.message}")
            runCatching { api.ack(id, false, e.message?.take(290)) }
        }
    }

    private fun openSocket(api: Api) {
        val ticket = api.wsTicket()
        val request = Request.Builder().url(api.wsUrl(ticket)).build()
        socket = api.http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                updateNotification("Connected · ready to print KOTs")
                wake.offer(Unit)
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                if (runCatching { JSONObject(text).optString("type") }.getOrNull() == "print.job") wake.offer(Unit)
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                socket = null
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                socket = null
            }
        })
    }

    @Synchronized private fun setStatus(printerId: String, status: String, error: String?) {
        statuses[printerId] = JSONObject().put("printer_id", printerId).put("status", status).put("error", error?.take(190) ?: JSONObject.NULL)
    }

    @Synchronized private fun takeStatuses(): JSONArray {
        val arr = JSONArray()
        statuses.values.forEach { arr.put(it) }
        statuses.clear()
        return arr
    }

    // ------------------------------------------------------------------ notification

    private fun notification(text: String): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Printing", NotificationManager.IMPORTANCE_LOW))
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
        return builder.setContentTitle("HelloTable Print")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_send)
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    private fun startInForeground(text: String) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification(text), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } else {
            startForeground(NOTIFICATION_ID, notification(text))
        }
    }

    private fun updateNotification(text: String) {
        lastStatus = text
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, notification(text))
    }

    companion object {
        const val CHANNEL = "printing"
        const val NOTIFICATION_ID = 1
        const val ACTION_STOP = "stop"
        @Volatile var lastStatus: String = ""

        fun start(context: Context) {
            val intent = Intent(context, PrintService::class.java)
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        }

        fun stop(context: Context) {
            context.startService(Intent(context, PrintService::class.java).setAction(ACTION_STOP))
        }
    }
}
