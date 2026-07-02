// Constants for the on-device Zepto engine. Mirrors backend/app/config.py, but
// only the knobs that matter on a standalone per-device app — every abuse
// control (tokens, per-IP/global/probe budgets, proxy) is irrelevant when each
// phone only ever touches its own IP, so none of that is ported.

export const WEB_BASE = "https://www.zepto.com"
export const BFF_BASE = "https://bff-gateway.zepto.com"
export const CDN_BASE = "https://cdn.zeptonow.com/production"
export const APP_VERSION = "16.2.11"
export const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"
// Store id Zepto's own web app uses as a placeholder context.
export const SAMPLE_STORE_ID = "0059ff6a-7eb0-477a-a7f5-69256f2c444b"

export const HANDSHAKE_MAX_AGE_MS = 6 * 3600 * 1000
export const RETRY_STATUSES = new Set([403, 429, 500, 502, 503, 504])

// How gentle to be with Zepto (and the phone). The server default was 5; a
// single residential device sweeping should stay modest.
export const ZEPTO_CONCURRENCY = 4

// Dark stores cover ~3km; probe points spaced wider than that may miss stores,
// tighter wastes requests.
export const GRID_SPACING_KM = 3.0
// A fresh probe within this distance of a grid point means the area is mapped.
export const PROBE_COVERAGE_KM = 2.0

// A serviceable probe stays trustworthy longer than an empty one.
export const SERVICEABLE_PROBE_TTL_DAYS = 90
export const UNSERVICEABLE_PROBE_TTL_DAYS = 30

// Radius ceiling. Cold-sweep cost grows with area (~radius²): 25km ≈ 253
// probes, 15km ≈ 91, 10km ≈ 37. On-device the user owns the trade-off, so this
// is just the top of the slider rather than an enforced server cap.
export const MAX_RADIUS_KM = 25
export const DEFAULT_RADIUS_KM = 10
