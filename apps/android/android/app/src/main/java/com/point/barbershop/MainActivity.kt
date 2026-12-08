package com.point.barbershop

import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.activity.EdgeToEdge
import androidx.activity.OnBackPressedCallback
import androidx.browser.customtabs.CustomTabsIntent
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient

/**
 * The one activity of the shell (add-android-shell design D3 · D4 · AS10): it shows the staff app of its
 * build, applies [NavigationPolicy] to every navigation, flushes the sign-in cookie when the app pauses and
 * sends Back through the page history before it leaves the app. Nothing else is native.
 */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        EdgeToEdge.enable(this)
        val bridge = bridge ?: return
        val serverUrl = bridge.serverUrl ?: return
        bridge.webViewClient = PolicyWebViewClient(bridge, NavigationPolicy(serverUrl))
        onBackPressedDispatcher.addCallback(this, BackThroughHistory(bridge))
    }

    /** `CookieManager` keeps the cookie in memory for a while: a sign-in followed by a swipe-away must survive (D4 · R1). */
    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    private inner class PolicyWebViewClient(bridge: Bridge, private val policy: NavigationPolicy) :
        BridgeWebViewClient(bridge) {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            when (val decision = policy.decide(request.url.toString())) {
                NavigationDecision.Load -> return false
                is NavigationDecision.OpenExternal -> openInCustomTab(decision.url)
                NavigationDecision.Refuse -> Unit
            }
            return true
        }
    }

    /** Chrome Custom Tabs; without a provider Android opens the default browser. */
    private fun openInCustomTab(url: String) {
        CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse(url))
    }

    /** Back: the page history first (a drawer is a history entry — AD-NAV-06), then the background. */
    private inner class BackThroughHistory(private val bridge: Bridge) : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            val webView = bridge.webView
            if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
        }
    }
}
