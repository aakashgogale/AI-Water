package com.hellotable.print

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Starts printing again after the tablet restarts or the app updates. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Prefs(context).paired) runCatching { PrintService.start(context) }
    }
}
