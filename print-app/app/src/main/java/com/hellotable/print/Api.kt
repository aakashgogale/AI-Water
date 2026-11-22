package com.hellotable.print

import android.content.Context
import android.os.Build
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

const val APP_VERSION = "1.0.3"

/** Printers print in parallel (one thread each): read-modify-write of the printed list is serialised. */
private val printedLock = Any()

class UnpairedException : Exception("This tablet was removed in the panel. Connect it again.")
class ApiException(message: String) : Exception(message)

/** Pairing details, kept in private app storage. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("hellotable_print", Context.MODE_PRIVATE)

    var server: String
        get() = sp.getString("server", "") ?: ""
        set(v) = sp.edit().putString("server", v).apply()
    var token: String
        get() = sp.getString("token", "") ?: ""
        set(v) = sp.edit().putString("token", v).apply()
    var agentId: String
        get() = sp.getString("agent_id", "") ?: ""
        set(v) = sp.edit().putString("agent_id", v).apply()
    val paired get() = server.isNotEmpty() && token.isNotEmpty()

    fun clear() = sp.edit().remove("token").remove("agent_id").apply()

    /** Job IDs already printed (so a retried job is confirmed, not printed twice). */
    fun printed(): MutableMap<String, Long> = synchronized(printedLock) {
        val raw = sp.getString("printed", "{}") ?: "{}"
        val obj = JSONObject(raw)
        obj.keys().asSequence().associateWith { obj.getLong(it) }.toMutableMap()
    }

    fun markPrinted(id: String) = synchronized(printedLock) {
        val map = printed()
        map[id] = System.currentTimeMillis()
        val cutoff = System.currentTimeMillis() - 48L * 3600 * 1000
        val obj = JSONObject()
        map.filterValues { it > cutoff }.forEach { (k, v) -> obj.put(k, v) }
        sp.edit().putString("printed", obj.toString()).apply()
    }
}

/** The HelloTable backend as seen by a print device. */
class Api(private val server: String, private val token: String = "") {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    private fun call(method: String, path: String, body: Any? = null): String {
        val builder = Request.Builder().url(server.trimEnd('/') + path)
            .header("User-Agent", "HelloTable-Print-Android/$APP_VERSION")
        if (token.isNotEmpty()) builder.header("Authorization", "Bearer $token")
        val payload = body?.toString()?.toRequestBody("application/json".toMediaType())
        builder.method(method, if (method == "GET") null else (payload ?: "{}".toRequestBody("application/json".toMediaType())))
        http.newCall(builder.build()).execute().use { res ->
            val text = res.body?.string() ?: ""
            if (res.code == 401 && token.isNotEmpty()) throw UnpairedException()
            if (res.code >= 400) {
                val detail = runCatching { JSONObject(text).optString("detail") }.getOrNull()
                throw ApiException(if (!detail.isNullOrEmpty()) detail else "Server error ${res.code}")
            }
            return text
        }
    }

    fun pair(code: String, name: String): JSONObject = JSONObject(call("POST", "/v1/print-agent/pair", JSONObject()
        .put("code", code).put("name", name).put("platform", "android").put("version", APP_VERSION)))

    fun heartbeat(discovered: JSONArray?, statuses: JSONArray): JSONObject {
        val body = JSONObject().put("version", APP_VERSION).put("platform", "android").put("statuses", statuses)
        if (discovered != null) body.put("discovered", discovered)
        return JSONObject(call("POST", "/v1/print-agent/heartbeat", body))
    }

    fun jobs(): JSONArray = JSONArray(call("GET", "/v1/print-agent/jobs"))

    fun ack(jobId: String, ok: Boolean, error: String? = null) {
        call("POST", "/v1/print-agent/jobs/$jobId/ack", JSONObject().put("ok", ok).put("error", error ?: JSONObject.NULL))
    }

    fun wsTicket(): String = JSONObject(call("POST", "/v1/print-agent/ws-ticket")).getString("ticket")

    fun wsUrl(ticket: String): String {
        val base = server.trimEnd('/').replaceFirst("https://", "wss://").replaceFirst("http://", "ws://")
        return "$base/v1/ws?ticket=" + java.net.URLEncoder.encode(ticket, "UTF-8")
    }

    companion object {
        fun deviceName(): String = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60)
    }
}
