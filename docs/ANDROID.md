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

## Releasing — automated (GitHub Actions)

Releases are **fully automated** by `.github/workflows/android-release.yml`:
push a version tag and CI builds a signed APK and attaches it to a GitHub
Release. `android/app/build.gradle` already reads the signing config from env
vars / gradle properties, so **no keystore or password is ever committed**.

### One-time setup

1. Create a signing key (keep the keystore + passwords private — this same key
   must sign every future release, or updates won't install over old ones):

   ```bash
   keytool -genkey -v -keystore zepto-finder.keystore \
     -alias zepto -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Add four repository secrets (Settings → Secrets and variables → Actions, or
   the `gh` CLI below — run from the repo):

   ```bash
   base64 -w0 zepto-finder.keystore | gh secret set ANDROID_KEYSTORE_BASE64
   gh secret set ANDROID_KEYSTORE_PASSWORD   # paste the store password
   gh secret set ANDROID_KEY_ALIAS -b zepto
   gh secret set ANDROID_KEY_PASSWORD        # paste the key password
   ```

   (On macOS `base64` has no `-w0`; use `base64 -i zepto-finder.keystore`.)

### Cutting a release

```bash
git tag v1.0.0
git push origin v1.0.0     # or your remote name
```

CI runs the test suite, builds the web assets, signs the APK, and publishes a
Release with `zepto-finder-v1.0.0.apk` attached. `versionName` comes from the
tag and `versionCode` from the CI run number — no manual bumping. You can also
trigger it by hand from the **Actions** tab (Run workflow → enter a version).

### Building a release APK locally (optional)

```bash
cd frontend/android
ZEPTO_KEYSTORE=/abs/path/zepto-finder.keystore \
ZEPTO_KEYSTORE_PASSWORD=… ZEPTO_KEY_ALIAS=zepto ZEPTO_KEY_PASSWORD=… \
  ./gradlew assembleRelease
# → app/build/outputs/apk/release/app-release.apk
```

Without those vars set, `assembleRelease` still runs but produces an *unsigned*
APK (`app-release-unsigned.apk`), which Android won't install — use the debug
APK above for quick local testing instead.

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
