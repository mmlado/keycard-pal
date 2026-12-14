package com.keycardpal

import com.facebook.react.bridge.ReactApplicationContext
import com.keycardpal.specs.NativeBuildConfigSpec

class BuildConfigModule(reactContext: ReactApplicationContext) :
    NativeBuildConfigSpec(reactContext) {
    override fun getTypedExportedConstants(): Map<String, Any> = mapOf(
        "INTERNET_ENABLED" to BuildConfig.INTERNET_ENABLED,
        "WC_PROJECT_ID" to BuildConfig.WC_PROJECT_ID,
    )
}
