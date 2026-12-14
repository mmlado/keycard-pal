package com.keycardpal

import android.view.WindowManager
import com.facebook.react.bridge.ReactApplicationContext
import com.keycardpal.specs.NativeScanDisplaySpec

class ScanDisplayModule(reactContext: ReactApplicationContext) :
    NativeScanDisplaySpec(reactContext) {
    override fun raise() = setWindow(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL, true)

    override fun restore() = setWindow(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE, false)

    private fun setWindow(brightness: Float, keepAwake: Boolean) {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            val window = activity.window
            window.attributes = window.attributes.apply { screenBrightness = brightness }
            if (keepAwake) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }
}
