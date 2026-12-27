package com.meshlink.app.service

import android.app.*
import android.content.Intent
import android.os.IBinder

/** Foreground service so relay/delivery can run with the screen off. Must show a persistent notification; user can stop it anytime.
 *  Android may still limit background work (Doze, OEM battery savers): never promise guaranteed relay. UNTESTED. */
class MeshService : Service() {
    override fun onCreate() {
        super.onCreate()
        val ch = NotificationChannel("mesh", "MeshLink network", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        startForeground(1, Notification.Builder(this, "mesh").setContentTitle("MeshLink is running")
            .setContentText("Nearby messaging active. Tap to open.").setSmallIcon(android.R.drawable.stat_sys_data_bluetooth).build())
        // TODO: start transports; honor Wi-Fi-only / charging-only / battery threshold / quotas from settings
    }
    override fun onStartCommand(i: Intent?, f: Int, s: Int) = START_STICKY
    override fun onBind(i: Intent?): IBinder? = null
}
