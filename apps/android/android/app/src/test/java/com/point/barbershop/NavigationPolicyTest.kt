package com.point.barbershop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

// add-android-shell task 3.2 — platform-runtime spec "The WebView shows only its own origin and opens other
// links outside" (ADR-003 · ADR-009 · API-AUTH-01 · design D3 · R1 · R3).
class NavigationPolicyTest {
    private val policy = NavigationPolicy("https://app.pilot.point.test")

    private fun external(url: String) = NavigationDecision.OpenExternal(url)

    @Test
    fun theBuildsOwnOriginLoads() {
        assertEquals(NavigationDecision.Load, policy.decide("https://app.pilot.point.test/"))
        assertEquals(NavigationDecision.Load, policy.decide("https://app.pilot.point.test/login?return_to=%2F"))
        assertEquals(NavigationDecision.Load, policy.decide("https://app.pilot.point.test/api/v1/me#top"))
    }

    @Test
    fun theSchemeAndTheHostIgnoreCase() {
        assertEquals(NavigationDecision.Load, policy.decide("HTTPS://APP.Pilot.Point.TEST/today"))
    }

    @Test
    fun theDefaultPortIsTheSameOrigin() {
        assertEquals(NavigationDecision.Load, policy.decide("https://app.pilot.point.test:443/today"))
    }

    @Test
    fun scenarioASocialLinkOpensOutside() {
        val facebook = "https://www.facebook.com/point.test"
        assertEquals(external(facebook), policy.decide(facebook))
    }

    @Test
    fun anotherHostPortOrSubdomainOpensOutsideNeverInTheWebView() {
        for (url in listOf(
            "https://point.test/",
            "https://app.pilot.point.test:8443/",
            "https://evil.app.pilot.point.test/",
            "https://app.pilot.point.test.evil.test/",
            "https://app.pilot.point.test./",
            "https://app.pilot.point.test@evil.test/",
        )) {
            assertEquals(url, external(url), policy.decide(url))
        }
    }

    @Test
    fun anAddressWithCredentialsIsNeverTheOwnOrigin() {
        val url = "https://user:secret@app.pilot.point.test/"
        assertEquals(external(url), policy.decide(url))
    }

    @Test
    fun scenarioAnotherSchemeIsRefused() {
        for (url in listOf(
            "http://app.example.test/",
            "http://app.pilot.point.test/",
            "file:///sdcard/",
            "javascript:alert(1)",
            "intent://scan/#Intent;scheme=zxing;end",
            "point://auth/handoff?done=1",
            "market://details?id=com.example",
            "data:text/html;base64,AAAA",
            "blob:https://app.pilot.point.test/0b1c",
            "content://media/external/images",
            "ftp://app.pilot.point.test/",
        )) {
            assertEquals(url, NavigationDecision.Refuse, policy.decide(url))
        }
    }

    @Test
    fun aMissingOrBrokenAddressIsRefused() {
        for (url in listOf(null, "", "   ", "not an address", "//app.pilot.point.test/", "https://", "https:// bad host/", "https://a b/")) {
            assertEquals(url, NavigationDecision.Refuse, policy.decide(url))
        }
    }

    @Test
    fun thePolicyOnlyBuildsFromAnHttpsOrigin() {
        assertThrows(IllegalArgumentException::class.java) { NavigationPolicy("http://app.pilot.point.test") }
        assertThrows(IllegalArgumentException::class.java) { NavigationPolicy("file:///sdcard/") }
        assertThrows(IllegalArgumentException::class.java) { NavigationPolicy("not an address") }
        assertThrows(IllegalArgumentException::class.java) { NavigationPolicy("") }
    }

    @Test
    fun aPolicyOfAnotherPortKeepsThatPort() {
        val custom = NavigationPolicy("https://app.point.test:8443")
        assertEquals(NavigationDecision.Load, custom.decide("https://app.point.test:8443/x"))
        assertEquals(external("https://app.point.test/x"), custom.decide("https://app.point.test/x"))
    }
}
