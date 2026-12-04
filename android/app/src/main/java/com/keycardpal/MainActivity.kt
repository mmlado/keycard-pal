package com.keycardpal

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.core.splashscreen.SplashScreen
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/** A stuck bundle must not leave the user on a splash that never ends. */
private const val SPLASH_TIMEOUT_MS = 5_000L

class MainActivity : ReactActivity() {
    override fun getMainComponentName(): String = "KeycardPal"

    override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

    override fun onCreate(savedInstanceState: Bundle?) {
        // Before super: the library replaces the window's theme with
        // `postSplashScreenTheme` and has to do it before the content view exists.
        val splashScreen = installSplashScreen()
        // A restored activity, and one started from recents, get an intent whose link was opened already.
        if (savedInstanceState != null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            intent.data = null
        } else {
            intent = asLink(intent)
        }
        // Saved state would bring back react-native-screens fragments, which cannot be restored and
        // crash a recreated activity. Not RNScreensFragmentFactory: R8 renames the classes it matches.
        super.onCreate(null)
        holdSplashUntilFirstJsFrame(splashScreen)
    }

    override fun onNewIntent(intent: Intent) {
        val link = asLink(intent)
        super.onNewIntent(link)
        // React Native drops a link that arrives before JavaScript runs; getInitialURL reads it from here.
        setIntent(link)
    }

    /** React Native's Linking reads only a VIEW intent's data, so shared text is handed over as one. */
    private fun asLink(intent: Intent): Intent {
        if (intent.action != Intent.ACTION_SEND) {
            return intent
        }
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        // Other text goes as an empty UR, which the review shows as an invalid code.
        val link = if (text.startsWith("ur:", ignoreCase = true)) text else "ur:"
        return Intent(intent).setAction(Intent.ACTION_VIEW).setData(Uri.parse(link))
    }

    /** The React root view stays empty until JavaScript mounts; the splash covers that gap. */
    private fun holdSplashUntilFirstJsFrame(splashScreen: SplashScreen) {
        val content = findViewById<ViewGroup>(android.R.id.content)
        var jsMounted = false
        splashScreen.setKeepOnScreenCondition { !jsMounted }
        // The splash is the background the first JS frame paints, so the system's fade and zoom is dropped.
        splashScreen.setOnExitAnimationListener { splashView ->
            splashView.remove()
            // Android 12 to 14 put back the status bar colour the window had before React Native's
            // edge-to-edge setup made it transparent: a black band in this dark theme.
            @Suppress("DEPRECATION")
            window.statusBarColor = Color.TRANSPARENT
        }

        val release =
            Runnable {
                jsMounted = true
                // The condition is read on the next pre-draw, which a stalled JS
                // thread would never schedule on its own.
                content.invalidate()
            }
        content.viewTreeObserver.addOnPreDrawListener(
            object : ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    if (!jsMounted && !hasMountedReactViews(content)) {
                        return true
                    }
                    content.viewTreeObserver.removeOnPreDrawListener(this)
                    release.run()
                    return true
                }
            },
        )
        content.postDelayed(release, SPLASH_TIMEOUT_MS)
    }

    private fun hasMountedReactViews(content: ViewGroup): Boolean =
        (0 until content.childCount).any { index ->
            val rootView = content.getChildAt(index)
            rootView is ViewGroup && rootView.childCount > 0
        }
}
