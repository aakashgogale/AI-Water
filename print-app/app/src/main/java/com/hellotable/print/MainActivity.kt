package com.hellotable.print

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject

/** One screen: connect with the code from the panel, then it just shows status and a test button. */
class MainActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var root: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 64, 48, 48) }
        setContentView(ScrollView(this).apply { addView(root) })
        askPermissions()
        render()
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    private fun render() {
        root.removeAllViews()
        title("HelloTable Print")
        if (!prefs.paired) renderPairing() else renderPaired()
    }

    private fun renderPairing() {
        text("Prints kitchen order tickets (KOTs) on Bluetooth and Wi-Fi printers.\n\n" +
            "1. Pair the Bluetooth printer in Android settings first (PIN usually 0000 or 1234).\n" +
            "2. In the HelloTable panel open Printers > Connect a device > Android tablet.\n" +
            "3. Enter the server address and the 6-digit code here.")
        val server = input("Server address", prefs.server.ifEmpty { "https://" }, InputType.TYPE_TEXT_VARIATION_URI)
        val code = input("6-digit code", "", InputType.TYPE_CLASS_NUMBER)
        val name = input("Name for this tablet", Api.deviceName(), InputType.TYPE_CLASS_TEXT)
        button("Connect") {
            val url = server.text.toString().trim().trimEnd('/')
            val c = code.text.toString().trim()
            if (!url.startsWith("http") || c.length != 6) { toast("Enter the server address and the 6-digit code"); return@button }
            Thread {
                try {
                    val res = Api(url).pair(c, name.text.toString().trim().ifEmpty { Api.deviceName() })
                    prefs.server = url
                    prefs.token = res.getString("token")
                    prefs.agentId = res.getString("agent_id")
                    runOnUiThread {
                        PrintService.start(this)
                        askBatteryExemption()
                        render()
                    }
                } catch (e: Exception) {
                    runOnUiThread { toast(e.message ?: "Couldn't connect") }
                }
            }.start()
        }
    }

    @SuppressLint("MissingPermission")
    private fun renderPaired() {
        PrintService.start(this)
        text("Connected to ${prefs.server}")
        text(PrintService.lastStatus.ifEmpty { "Starting…" })
        text("\nNow add this tablet's printers in the panel under Printers. Keep the \"HelloTable Print\" notification: it lets KOTs print with the screen off.")

        title("Test a printer")
        val bt = (getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
        val bonded = runCatching { bt?.bondedDevices?.toList() }.getOrNull().orEmpty()
        if (bonded.isEmpty()) text("No paired Bluetooth devices.")
        bonded.forEach { d ->
            button("Test ${d.name ?: d.address}") { testPrint(JSONObject().put("type", "bluetooth").put("address", d.address)) }
        }
        val ip = input("Or a network printer's IP", "", InputType.TYPE_CLASS_TEXT)
        button("Test network printer") {
            val host = ip.text.toString().trim()
            if (host.isNotEmpty()) testPrint(JSONObject().put("type", "tcp").put("address", host).put("port", 9100))
        }

        title("")
        button("Disconnect this tablet") {
            PrintService.stop(this)
            prefs.clear()
            render()
        }
    }

    private fun testPrint(transport: JSONObject) {
        Thread {
            val result = runCatching { Printers.send(this, transport, Printers.testSlip()) }
            runOnUiThread { toast(result.exceptionOrNull()?.message ?: "Sent. Check the printer.") }
        }.start()
    }

    private fun askPermissions() {
        val wanted = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 31) wanted += Manifest.permission.BLUETOOTH_CONNECT
        if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
        val missing = wanted.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty() && Build.VERSION.SDK_INT >= 23) requestPermissions(missing.toTypedArray(), 1)
    }

    @SuppressLint("BatteryLife")
    private fun askBatteryExemption() {
        if (Build.VERSION.SDK_INT < 23) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(packageName)) {
            runCatching {
                startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
            }
        }
    }

    // ------------------------------------------------------------------ tiny view helpers

    private fun title(t: String) = root.addView(TextView(this).apply { text = t; textSize = 22f; setPadding(0, 32, 0, 16) })

    private fun text(t: String) = root.addView(TextView(this).apply { text = t; textSize = 15f; setPadding(0, 8, 0, 8) })

    private fun input(hint: String, value: String, type: Int): EditText = EditText(this).apply {
        this.hint = hint
        setText(value)
        inputType = type
        root.addView(this)
    }

    private fun button(label: String, onClick: () -> Unit) = root.addView(Button(this).apply {
        text = label
        gravity = Gravity.CENTER
        setOnClickListener { onClick() }
    })

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
}
