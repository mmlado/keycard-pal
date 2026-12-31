package com.keycardpal

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.os.Build
import android.os.PersistableBundle
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.keycardpal.specs.NativeSecretClipboardSpec

class SecretClipboardModule(reactContext: ReactApplicationContext) :
    NativeSecretClipboardSpec(reactContext) {
    private val clipboard = reactContext.getSystemService(ClipboardManager::class.java)

    override fun write(text: String, endsAt: Double, localOnly: Boolean, promise: Promise) {
        val clip = ClipData.newPlainText(null, text)
        clip.description.extras = PersistableBundle().apply {
            putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
            putLong(ENDS_AT, endsAt.toLong())
        }
        clipboard.setPrimaryClip(clip)
        promise.resolve(null)
    }

    override fun endsAt(promise: Promise) = promise.resolve(ownCopyEndsAt().toDouble())

    override fun clear(endsAt: Double, promise: Promise) {
        if (ownCopyEndsAt() == endsAt.toLong()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                clipboard.clearPrimaryClip()
            } else {
                clipboard.setPrimaryClip(ClipData.newPlainText(null, ""))
            }
        }
        promise.resolve(null)
    }

    // The description only: reading another app's clip shows Android's paste notice.
    private fun ownCopyEndsAt(): Long =
        clipboard.primaryClipDescription?.extras?.getLong(ENDS_AT) ?: 0L

    private companion object {
        const val ENDS_AT = "com.keycardpal.SECRET_ENDS_AT"
    }
}
