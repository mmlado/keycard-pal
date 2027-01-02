package com.keycardpal

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.keycardpal.specs.NativeBuildConfigSpec
import com.keycardpal.specs.NativeScanDisplaySpec
import com.keycardpal.specs.NativeSecretClipboardSpec

class AppModulesPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = when (name) {
        NativeBuildConfigSpec.NAME -> BuildConfigModule(reactContext)
        NativeScanDisplaySpec.NAME -> ScanDisplayModule(reactContext)
        NativeSecretClipboardSpec.NAME -> SecretClipboardModule(reactContext)
        else -> null
    }

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            NativeBuildConfigSpec.NAME to turboModuleInfo(NativeBuildConfigSpec.NAME, BuildConfigModule::class.java),
            NativeScanDisplaySpec.NAME to turboModuleInfo(NativeScanDisplaySpec.NAME, ScanDisplayModule::class.java),
            NativeSecretClipboardSpec.NAME to turboModuleInfo(NativeSecretClipboardSpec.NAME, SecretClipboardModule::class.java),
        )
    }

    private fun turboModuleInfo(name: String, module: Class<*>) = ReactModuleInfo(
        name = name,
        className = module.name,
        canOverrideExistingModule = false,
        needsEagerInit = false,
        isCxxModule = false,
        isTurboModule = true,
    )
}
