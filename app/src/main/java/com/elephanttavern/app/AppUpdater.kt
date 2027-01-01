package com.elephanttavern.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

private const val CHECK_INTERVAL = 12 * 60 * 60_000L

/**
 * All state transitions are on the UI thread. Network, SHA-256 and APK parsing use a
 * dedicated serial worker, never the watchdog that checks the embedded Node server.
 */
internal class AppUpdater(private val activity: Activity, private val changed: () -> Unit) {
    private val ui = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "et-update") }
    private val prefs = activity.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val connection = activity.getSystemService(ConnectivityManager::class.java)
    private val current = activity.packageManager.getPackageInfo(activity.packageName, 0)
    private val apk = UpdateProvider.apk(activity)
    private var mode = prefs.getString("mode", "wifi") ?: "wifi"
    private var checkedAt = prefs.getLong("checkedAt", 0)
    private var release = runCatching { UpdatePackage.parse(prefs.getString("manifest", "").orEmpty()) }
        .getOrNull()?.takeIf { it.code > current.buildNumber() }
    private var status = "idle"
    private var foreground = false
    private var waitingPermission = false
    private var automatic = false
    private var closed = false
    @Volatile private var generation = 0
    @Volatile var state = "{}"
        private set

    init {
        apk.parentFile?.listFiles()?.filter { it.name.startsWith("pending-") }?.forEach { it.delete() }
        discardStale()
        settle()
    }

    private fun cached() = release?.let {
        apk.length() == it.size && prefs.getString("verified", null) == it.sha
    } == true

    private fun discardStale() {
        if (!cached()) {
            apk.delete()
            prefs.edit().remove("verified").apply()
        }
    }

    private fun emit(next: String, message: String = "", downloaded: Long = if (cached()) apk.length() else 0L) {
        status = next
        state = JSONObject()
            .put("status", next).put("mode", mode).put("current", current.versionName ?: "")
            .put("version", release?.name ?: "").put("size", release?.size ?: 0L)
            .put("downloaded", downloaded).put("checkedAt", checkedAt).put("message", message)
            .toString()
        changed()
    }

    private fun settle(message: String = "") {
        automatic = false
        emit(when {
            cached() -> "ready"
            message.isNotEmpty() -> "error"
            release != null -> "available"
            checkedAt > 0 -> "current"
            else -> "idle"
        }, message)
    }

    private fun busy() = status == "checking" || status == "downloading" || status == "verifying"
    private fun unmetered() = runCatching { connection?.isActiveNetworkMetered == false }.getOrDefault(false)

    private val probe = Runnable {
        if (closed || !foreground || busy() || status == "permission" || mode == "off") return@Runnable
        if (connection?.activeNetwork == null) return@Runnable
        val last = prefs.getLong("attempt", 0)
        if (System.currentTimeMillis() - last !in 0 until CHECK_INTERVAL) checkForUpdate(true)
        else autoDownload()
    }

    // A check on mobile data can leave an update waiting for Wi-Fi. React when
    // the default network changes while the player is still reading.
    private val networks = object : ConnectivityManager.NetworkCallback() {
        private var last: Pair<Network, Boolean>? = null

        override fun onLost(network: Network) {
            if (last?.first == network) last = null
        }

        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
            if (mode == "off" || !foreground || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return
            // Bandwidth and signal strength also trigger this callback. Do not let
            // ordinary variation postpone the initial check or wake the UI.
            val now = network to caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            if (now == last) return
            last = now
            ui.removeCallbacks(probe)
            ui.postDelayed(probe, 12_000)
        }
    }

    fun resume() {
        foreground = true
        if (waitingPermission) {
            waitingPermission = false
            if (status == "permission" && allowed()) install()
        }
        // Keep the first render, initial server and chat load free of external requests.
        ui.postDelayed(probe, 12_000)
        runCatching { connection?.registerDefaultNetworkCallback(networks, ui) }
    }

    fun pause() {
        foreground = false
        ui.removeCallbacks(probe)
        runCatching { connection?.unregisterNetworkCallback(networks) }
    }

    fun close() {
        closed = true
        generation++
        worker.shutdownNow()
        ui.removeCallbacksAndMessages(null)
    }

    fun action(command: String?) {
        if (closed || !foreground) return
        when (command) {
            "check" -> if (!busy()) checkForUpdate(false)
            "download" -> if (!busy() && !cached()) download(false)
            "install" -> if (!busy()) install()
            "cancel" -> if (busy()) {
                generation++
                if (status == "downloading") prefs.edit().putLong("skip", release?.code ?: 0).apply()
                settle()
            }
            "mode:off", "mode:notify", "mode:wifi" -> {
                mode = command.substringAfter(':')
                prefs.edit().putString("mode", mode).remove("skip").apply()
                if (automatic && (mode == "off" || (mode != "wifi" && status == "downloading"))) {
                    generation++
                    settle()
                } else {
                    val old = JSONObject(state)
                    emit(status, old.optString("message"), old.optLong("downloaded"))
                }
                if (!busy() && mode != "off") {
                    if (System.currentTimeMillis() - checkedAt !in 0 until CHECK_INTERVAL) checkForUpdate(false)
                    else autoDownload()
                }
            }
        }
    }

    private fun checkForUpdate(auto: Boolean) {
        val ticket = ++generation
        automatic = auto
        prefs.edit().putLong("attempt", System.currentTimeMillis()).apply()
        emit("checking")
        worker.execute {
            try {
                val raw = UpdatePackage.fetch()
                val found = UpdatePackage.parse(raw)
                ui.post {
                    if (ticket != generation) return@post
                    checkedAt = System.currentTimeMillis()
                    prefs.edit().putLong("checkedAt", checkedAt).putString("manifest", raw).apply()
                    release = found.takeIf { it.code > current.buildNumber() }
                    discardStale()
                    settle()
                    autoDownload()
                }
            } catch (_: Exception) {
                ui.post { if (ticket == generation) settle("Не удалось проверить обновления. Попробуйте позже.") }
            }
        }
    }

    private fun autoDownload() {
        if (foreground && status == "available" && mode == "wifi" &&
            prefs.getLong("skip", 0) != release?.code && unmetered()) download(true)
    }

    private fun download(auto: Boolean) {
        val update = release ?: return
        val ticket = ++generation
        automatic = auto
        emit("downloading")
        worker.execute {
            var pending: File? = null
            var error = "Не удалось скачать обновление. Проверьте сеть и свободное место."
            try {
                val dir = requireNotNull(apk.parentFile)
                dir.mkdirs()
                val file = File.createTempFile("pending-", ".apk", dir)
                pending = file
                var last = 0L
                update.download(file) { bytes ->
                    kotlin.check(ticket == generation)
                    val now = SystemClock.elapsedRealtime()
                    if (now - last >= 350 || bytes == update.size) {
                        if (auto && !unmetered()) {
                            error = ""
                            throw InterruptedException()
                        }
                        last = now
                        ui.post { if (ticket == generation) emit("downloading", downloaded = bytes) }
                    }
                }
                error = "Проверка APK не пройдена. Установка отменена."
                require(file.setReadOnly())
                update.verify(activity, file)
                ui.post {
                    if (ticket != generation || !file.renameTo(apk)) {
                        file.delete()
                        if (ticket == generation) settle("Не удалось сохранить обновление.")
                    } else {
                        prefs.edit().putString("verified", update.sha).remove("skip").apply()
                        settle()
                    }
                }
            } catch (_: Exception) {
                pending?.delete()
                ui.post { if (ticket == generation) settle(error) }
            }
        }
    }

    private fun allowed() = runCatching { activity.packageManager.canRequestPackageInstalls() }.getOrDefault(false)

    // Called only by the explicit install button or on return from its permission screen.
    private fun install() {
        val update = release ?: return
        if (!cached()) {
            discardStale()
            settle()
            return
        }
        if (!allowed()) {
            emit("permission")
            try {
                val uri = Uri.fromParts("package", activity.packageName, null)
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, uri))
                waitingPermission = true
            } catch (_: Exception) {
                settle("Разрешите установку приложений из Elephant Tavern в настройках Android.")
            }
            return
        }
        val ticket = ++generation
        emit("verifying")
        worker.execute {
            val valid = runCatching { update.verify(activity, apk) }.isSuccess
            ui.post {
                if (ticket != generation) return@post
                if (!valid) {
                    apk.delete()
                    prefs.edit().remove("verified").apply()
                    settle("Проверка APK не пройдена. Скачайте обновление заново.")
                    return@post
                }
                settle()
                if (!foreground || !allowed()) return@post
                try {
                    activity.startActivity(Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(UpdateProvider.uri(activity), UpdateProvider.MIME)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    })
                } catch (_: Exception) {
                    settle("Не удалось открыть установщик Android.")
                }
            }
        }
    }
}
