package com.elephanttavern.app

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

private const val RELEASE = "https://github.com/distortedvirgo-cloud/elephant-tavern/releases/download/android-updates/"
private const val MAX_SIZE = 384 * 1024 * 1024L
private val allowedHosts = setOf(
    "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
    "github-releases.githubusercontent.com",
)

internal fun trustedUpdateUrl(url: URL) = url.protocol == "https" && url.host in allowedHosts &&
    (url.port == -1 || url.port == 443) && url.userInfo == null

// A release never supplies a URL or a path. GitHub redirects assets to a time-limited CDN URL.
private fun <T> readAsset(name: String, limit: Long, consume: (InputStream) -> T): T {
    var url = URL(RELEASE + name)
    repeat(5) {
        require(trustedUpdateUrl(url))
        val conn = url.openConnection() as HttpsURLConnection
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 12_000
        conn.readTimeout = 20_000
        conn.setRequestProperty("Accept-Encoding", "identity")
        conn.setRequestProperty("User-Agent", "ElephantTavern-Android")
        try {
            when (conn.responseCode) {
                200 -> {
                    require(conn.contentLengthLong <= limit)
                    return conn.inputStream.use(consume)
                }
                301, 302, 303, 307, 308 -> url = URL(url, requireNotNull(conn.getHeaderField("Location")))
                else -> error("Update service unavailable")
            }
        } finally {
            conn.disconnect()
        }
    }
    error("Too many redirects")
}

@Suppress("DEPRECATION")
internal fun PackageInfo.buildNumber(): Long =
    if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()

@Suppress("DEPRECATION")
private fun PackageInfo.signers() =
    if (Build.VERSION.SDK_INT >= 28) signingInfo?.apkContentsSigners?.toSet().orEmpty()
    else signatures?.toSet().orEmpty()

internal data class UpdatePackage(val code: Long, val name: String, val size: Long, val sha: String) {
    companion object {
        fun parse(text: String): UpdatePackage {
            val obj = JSONObject(text)
            val code = obj.get("versionCode").toString().toLong()
            val name = obj.get("versionName") as String
            val size = obj.get("size").toString().toLong()
            val sha = obj.get("sha256") as String
            require(code in 1..2_100_000_000L && size in 1..MAX_SIZE)
            require(name.matches(Regex("[a-zA-Z0-9._+-]{1,64}")))
            require(sha.matches(Regex("[a-f0-9]{64}")))
            return UpdatePackage(code, name, size, sha)
        }

        fun fetch(): String = readAsset("update.json", 4096L) { input ->
            val bytes = ByteArrayOutputStream()
            input.copyBounded(4096, bytes)
            bytes.toString("UTF-8")
        }
    }

    fun download(file: File, progress: (Long) -> Unit) {
        require(file.usableSpace > size + 8 * 1024 * 1024)
        readAsset("elephant-tavern-$code.apk", size) { input ->
            file.outputStream().use { out ->
                require(input.copyBounded(size, out, progress) == size)
            }
        }
    }

    // Repeat all checks immediately before handing the private file to the system installer.
    @Suppress("DEPRECATION")
    fun verify(context: Context, file: File) {
        require(file.length() == size)
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val chunk = ByteArray(128 * 1024)
            while (true) {
                val n = input.read(chunk)
                if (n < 0) break
                digest.update(chunk, 0, n)
            }
        }
        require(digest.digest().joinToString("") { "%02x".format(it) } == sha)
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val pm = context.packageManager
        val current = pm.getPackageInfo(context.packageName, flags)
        val apk = requireNotNull(pm.getPackageArchiveInfo(file.absolutePath, flags))
        require(apk.packageName == current.packageName && apk.versionName == name)
        require(apk.buildNumber() == code && code > current.buildNumber())
        val installed = current.signers()
        require(installed.isNotEmpty() && installed == apk.signers())
    }
}

internal fun InputStream.copyBounded(limit: Long, output: java.io.OutputStream, progress: (Long) -> Unit = {}): Long {
    require(limit > 0)
    val buffer = ByteArray(minOf(limit, 128L * 1024).toInt())
    var total = 0L
    while (true) {
        val n = read(buffer)
        if (n < 0) return total
        total += n
        require(total <= limit)
        output.write(buffer, 0, n)
        progress(total)
    }
}
