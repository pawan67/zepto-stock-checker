# Zepto Finder — Android app

A **fully standalone** Android build of Zepto Finder. Unlike the hosted web app,
it needs **no backend, no proxy, and no shared server**: every Zepto request is
made **on the phone, over the user's own IP**. That sidesteps the single thing
that gets a shared instance blocked (one VPS IP serving everyone), so it scales
to "everyone can use it" for free.

## Why an app (and not just the website)?

Zepto's internal API can't be called from a browser tab — it enforces CORS and
the store-discovery sweep depends on reading `Set-Cookie` headers, which WebView
JavaScript is forbidden from doing. A **native** HTTP request has neither limit.
So the app ships a tiny native plugin (`ZeptoHttpPlugin`, OkHttp) that does the
raw requests, and the entire Zepto engine — handshake, geocode, the serviceable-
store sweep, stock checks, and an on-device cache — runs in TypeScript on top of
it. See `frontend/src/lib/zepto/`.

## Architecture

The web UI is reused as-is via [Capacitor](https://capacitorjs.com). One UI
codebase runs two ways, chosen at runtime in `frontend/src/lib/api.ts`:

| Platform | Data source | Zepto traffic |
| -------- | ----------- | ------------- |
| Web      | `HttpDataSource` → FastAPI backend (unchanged) | from the server's IP |
| Android  | `LocalDataSource` → on-device engine           | **from the phone's IP** |

Key on-device pieces (`frontend/src/lib/zepto/`):

- `native-bridge.ts` ↔ `android/.../ZeptoHttpPlugin.java` — the CORS/cookie
  escape hatch. The native side is **stateless**; all cookie state lives in TS
  (`http-bridge.ts` `CookieJar`), mirroring the backend's `httpx` client.
- `zepto-client.ts`, `parse.ts`, `links.ts`, `grid.ts` — ports of the backend's
  `zepto.py` / `links.py` / `grid.py`, kept 1:1 (secondary-store fallback,
  `not_carried` handling, centroid store-location estimate, cache-aware sweep).
- `store-cache.ts` + `preferences-persistence.ts` — the discovered-store cache,
  persisted per-device via Capacitor Preferences.
- `search.ts` — the orchestrator (port of `search.py`), emitting the same event
  shapes the UI already consumes, minus the server-only abuse budgets.

The Python backend stays in the repo for the web deployment; the app just
doesn't use it.

## Prerequisites

- Node 20+ and pnpm
- JDK 17+ (JDK 21 works)
- Android SDK (via Android Studio, or command-line tools). `compileSdk` 36.
- Set `sdk.dir` in `frontend/android/local.properties`, or export `ANDROID_HOME`.

## Build a debug APK

```bash
cd frontend
pnpm install
pnpm build                 # web assets → dist/
npx cap sync android       # copy dist + native plugins into the Android project
cd android
./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

Install it on a device:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Or open `frontend/android` in Android Studio and hit Run.

## Release APK for GitHub Releases

The app is distributed as a **signed APK attached to GitHub Releases** (users
sideload it — no Play Store review, no fees, fitting for an unofficial tool).

1. Create a signing key once (keep the keystore + passwords private, never
   commit them):

   ```bash
   keytool -genkey -v -keystore zepto-finder.keystore \
     -alias zepto -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Point Gradle at it — e.g. via `~/.gradle/gradle.properties`:

   ```properties
   ZEPTO_KEYSTORE=/absolute/path/zepto-finder.keystore
   ZEPTO_KEYSTORE_PASSWORD=…
   ZEPTO_KEY_ALIAS=zepto
   ZEPTO_KEY_PASSWORD=…
   ```

   and add a `signingConfig` to `android/app/build.gradle` reading those
   properties for the `release` build type.

3. Build and attach:

   ```bash
   ./gradlew assembleRelease
   # → app/build/outputs/apk/release/app-release.apk
   gh release create v1.0.0 app/build/outputs/apk/release/app-release.apk
   ```

Bump `versionCode` / `versionName` in `android/app/build.gradle` for each
release. (An in-app "update available" check against the GitHub Releases API is
a nice future add.)

## Tests

The whole on-device engine is verified on a laptop, no device needed — the
Vitest suite is a 1:1 port of the backend's pytest suite (grid, links, parsing,
client cookie flow, store cache, and the search orchestrator):

```bash
cd frontend
pnpm test
```

## The one device-only risk

Everything except the live cookie flow is covered by tests. The load-bearing
unknown is whether a real phone's IP + the native cookie handshake behave like
the server does. Verify on a device: paste a Zepto link, set a location, search
— if the home store resolves and stock shows up, the sweep works too. If Zepto
starts returning `403`s from the handshake, the device IP is being flagged
(rare for residential/mobile, common for datacenter VPN exits).
