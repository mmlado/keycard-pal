package com.keycardpal

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.viewmanagers.CameraViewManagerDelegate
import com.facebook.react.viewmanagers.CameraViewManagerInterface

class CameraViewManager :
    SimpleViewManager<CameraView>(),
    CameraViewManagerInterface<CameraView> {
    private val delegate = CameraViewManagerDelegate(this)

    override fun getDelegate(): ViewManagerDelegate<CameraView> = delegate

    override fun getName() = NAME

    override fun createViewInstance(context: ThemedReactContext) = CameraView(context)

    override fun getExportedCustomDirectEventTypeConstants() =
        mapOf(
            ReadCodeEvent.EVENT_NAME to mapOf("registrationName" to "onReadCode"),
        )

    companion object {
        const val NAME = "CameraView"
    }
}
