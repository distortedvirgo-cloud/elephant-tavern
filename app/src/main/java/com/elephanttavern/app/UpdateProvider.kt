package com.elephanttavern.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/** Single private read-only file. Only Android's installer receives a temporary URI grant. */
class UpdateProvider : ContentProvider() {
    companion object {
        const val MIME = "application/vnd.android.package-archive"
        fun uri(context: Context): Uri = Uri.parse("content://" + context.packageName + ".updates/update.apk")
        fun apk(context: Context) = File(context.cacheDir, "updates/update.apk")
    }

    override fun onCreate() = true

    private fun resolve(uri: Uri): File {
        val ctx = requireNotNull(context)
        if (uri != UpdateProvider.uri(ctx)) throw FileNotFoundException()
        return apk(ctx)
    }

    override fun getType(uri: Uri) = if (uri == UpdateProvider.uri(requireNotNull(context))) MIME else null

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException()
        return ParcelFileDescriptor.open(resolve(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(
        uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?,
    ): MatrixCursor {
        val file = resolve(uri)
        val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(columns, 1).apply {
            val row = newRow()
            for (column in columns) {
                row.add(when (column) {
                    OpenableColumns.DISPLAY_NAME -> file.name
                    OpenableColumns.SIZE -> file.length()
                    else -> null
                })
            }
        }
    }

    override fun insert(uri: Uri, values: ContentValues?) = throw UnsupportedOperationException()
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) =
        throw UnsupportedOperationException()
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = throw UnsupportedOperationException()
}
