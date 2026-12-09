# apps/android — Android shell (Capacitor)

The Android `.apk` of D-PLT-01, built with **Capacitor** (ADR-003): a native Android project whose WebView
loads the hosted staff app of its build (`APP_ORIGIN`, `server.url`) — no page of the staff app is bundled, so a
web release reaches the phone on its next page load. The Bluetooth printer plug-in of D-PAY-07 arrives with the
printer test (add-android-shell task 4.1). Pinned versions: `VERSIONS.md` → _Android shell_.

## One APK per environment

- `APP_ORIGIN` — the staff host the APK shows (`https:` origin, required: a build without it fails).
- `ANDROID_ENV` — `development` (default), `pilot` or `production`; the application id is
  `com.point.barbershop.<env>` and Gradle gets it as `-PpointEnv=<env>` (version: `-PpointVersionName`,
  `-PpointVersionCode`).
- The WebView loads only that host; another `https:` address opens in Chrome Custom Tabs; any other scheme is
  refused (`NavigationPolicy`). Cleartext traffic is off. There is no updater and no store (AS3).

## Run

```sh
cd apps/android
APP_ORIGIN=https://app.<host> ANDROID_ENV=pilot pnpm sync      # offline page + cap sync
pnpm exec vitest run                                           # config and offline page (Vitest)
cd android && ./gradlew testDebugUnitTest                      # NavigationPolicy (JUnit)
```

An APK is built by CI (`.github/workflows/android-shell.yml`); a full Android build is not run on the shared
development machine. The signing key is never in the repository: the release job reads it from the secrets of the
GitHub environment `release` (owner AS-C = A).
