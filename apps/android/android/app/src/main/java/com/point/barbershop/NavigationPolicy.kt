package com.point.barbershop

import java.net.URI
import java.net.URISyntaxException

/** What the WebView does with an address (add-android-shell design D3 · ADR-003). */
sealed interface NavigationDecision {
    /** The address is the build's own origin: the WebView loads it. */
    data object Load : NavigationDecision

    /** Another `https:` address: Chrome Custom Tabs (the default browser) opens it, the app keeps its page. */
    data class OpenExternal(val url: String) : NavigationDecision

    /** Anything else (`http:`, `file:`, `javascript:`, `intent:`, a custom scheme): nothing loads, nothing opens. */
    data object Refuse : NavigationDecision
}

/**
 * The trust boundary of the shell: the WebView shows only `APP_ORIGIN`. Pure and JVM-testable (no Android
 * types), so the rule is unit-tested without a device.
 */
class NavigationPolicy(appOrigin: String) {
    private val scheme: String
    private val host: String
    private val port: Int

    init {
        val origin = parse(appOrigin) ?: throw IllegalArgumentException("APP_ORIGIN is not an address")
        require(origin.scheme.equals(HTTPS, ignoreCase = true)) { "APP_ORIGIN must be an https: address" }
        scheme = HTTPS
        host = requireNotNull(origin.host) { "APP_ORIGIN has no host" }.lowercase()
        port = effectivePort(origin)
    }

    fun decide(url: String?): NavigationDecision {
        val target = url?.let(::parse) ?: return NavigationDecision.Refuse
        if (!target.scheme.equals(HTTPS, ignoreCase = true)) return NavigationDecision.Refuse
        val targetHost = target.host ?: return NavigationDecision.Refuse
        val own =
            target.rawUserInfo == null &&
                targetHost.lowercase() == host &&
                effectivePort(target) == port
        return if (own) NavigationDecision.Load else NavigationDecision.OpenExternal(url)
    }

    private fun parse(text: String): URI? =
        try {
            URI(text.trim()).takeIf { it.scheme != null }
        } catch (_: URISyntaxException) {
            null
        }

    private fun effectivePort(uri: URI): Int = if (uri.port == -1) HTTPS_PORT else uri.port

    private companion object {
        const val HTTPS = "https"
        const val HTTPS_PORT = 443
    }
}
