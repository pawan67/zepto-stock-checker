// All Zepto-specific knowledge for the on-device engine: hosts, headers,
// cookies, the retrying request loop, and the four primitives the search uses.
// Direct port of backend/app/zepto.py — if Zepto changes their API, this is the
// only module (besides parse.ts) that should need fixing.

import {
  APP_VERSION,
  BFF_BASE,
  HANDSHAKE_MAX_AGE_MS,
  RETRY_STATUSES,
  USER_AGENT,
  WEB_BASE,
  ZEPTO_CONCURRENCY,
} from "./config"
import {
  type BridgeRequest,
  type BridgeResponse,
  CookieJar,
  type HttpBridge,
  Semaphore,
  sleep as defaultSleep,
} from "./http-bridge"
import { PVID_RE } from "./links"
import { parseProductDetail, parseServiceability } from "./parse"
import {
  type ProductAtStore,
  type StoreResolution,
  ZeptoError,
  productAtStore,
} from "./types"

export interface Suggestion {
  place_id: string
  description: string
  main_text: string
  secondary_text: string
}

interface RawPrediction {
  place_id: string
  description?: string
  structured_formatting?: { main_text?: string; secondary_text?: string }
}

export interface GeocodeResult {
  lat: number
  lng: number
  label: string
}

interface RequestOpts {
  headers?: Record<string, string>
  body?: string
  followRedirects?: boolean
}

export interface ZeptoClientOptions {
  bridge: HttpBridge
  concurrency?: number
  /** Injectable so tests skip the real backoff delays. */
  sleep?: (ms: number) => Promise<void>
}

export class ZeptoClient {
  private bridge: HttpBridge
  private jar = new CookieJar()
  private sem: Semaphore
  private sleep: (ms: number) => Promise<void>
  private handshakeMutex = new Semaphore(1)
  private handshakeAt = 0

  constructor(opts: ZeptoClientOptions) {
    this.bridge = opts.bridge
    this.sem = new Semaphore(opts.concurrency ?? ZEPTO_CONCURRENCY)
    this.sleep = opts.sleep ?? defaultSleep
  }

  // -- session --------------------------------------------------------------

  async ensureSession(force = false): Promise<void> {
    await this.handshakeMutex.run(async () => {
      if (!force && Date.now() - this.handshakeAt < HANDSHAKE_MAX_AGE_MS) return
      // HEAD issues the same session cookies as GET without downloading the
      // ~125 KB homepage body. Some edges/WAFs reject a cold HEAD, so fall back
      // to a (browser-like) GET before giving up.
      let resp = await this.bareRequest({
        method: "HEAD",
        url: WEB_BASE + "/",
        headers: { Accept: "text/html" },
      })
      if (resp.status !== 200) {
        resp = await this.bareRequest({
          method: "GET",
          url: WEB_BASE + "/",
          headers: { Accept: "text/html" },
        })
      }
      // A blocked IP answers 403/429 here. Raise ZeptoError (not a raw network
      // error) so callers' `catch (ZeptoError)` degrades gracefully.
      if (resp.status !== 200) {
        throw new ZeptoError(
          `handshake blocked: HTTP ${resp.status} — this IP is likely flagged by Zepto`
        )
      }
      if (!this.jar.get("session_id")) {
        throw new ZeptoError("handshake did not issue session cookies")
      }
      this.handshakeAt = Date.now()
    })
  }

  private bffHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      platform: "WEB",
      tenant: "ZEPTO",
      "x-without-bearer": "true",
      app_version: APP_VERSION,
      Origin: WEB_BASE,
      Referer: WEB_BASE + "/",
    }
    const xsrf = this.jar.get("XSRF-TOKEN")
    if (xsrf) headers["x-xsrf-token"] = decodeURIComponent(xsrf)
    return headers
  }

  /** One HTTP call with jar cookies applied and Set-Cookie absorbed — no retry,
   * no handshake, no concurrency gate. Used by the handshake and internally. */
  private async bareRequest(req: BridgeRequest): Promise<BridgeResponse> {
    const headers: Record<string, string> = {
      "User-Agent": USER_AGENT,
      "Accept-Language": "en-IN,en;q=0.9",
      ...req.headers,
    }
    // Merge jar cookies with any explicit Cookie header (e.g. user_position),
    // the way httpx layers its jar on top of a per-request Cookie header.
    const jarCookie = this.jar.header()
    const explicit = headers["Cookie"]
    const cookie = [jarCookie, explicit].filter(Boolean).join("; ")
    if (cookie) headers["Cookie"] = cookie
    else delete headers["Cookie"]
    const resp = await this.bridge.request({ ...req, headers })
    if (resp.setCookies.length) this.jar.ingest(resp.setCookies)
    return resp
  }

  private async request(method: string, url: string, opts: RequestOpts = {}): Promise<BridgeResponse> {
    await this.ensureSession()
    let last: BridgeResponse | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      let resp: BridgeResponse
      try {
        resp = await this.sem.run(() =>
          this.bareRequest({ method, url, headers: opts.headers, body: opts.body, followRedirects: opts.followRedirects })
        )
      } catch (e) {
        if (attempt === 2) throw new ZeptoError(`request failed: ${String(e)}`)
        await this.sleep(1500 * 2 ** attempt)
        continue
      }
      if (!RETRY_STATUSES.has(resp.status)) return resp
      last = resp
      if (resp.status === 401 || resp.status === 403) {
        await this.ensureSession(true)
      }
      await this.sleep(1500 * 2 ** attempt)
    }
    // caller decides what a non-2xx means
    return last as BridgeResponse
  }

  // -- geocoding ------------------------------------------------------------

  async autocomplete(query: string): Promise<Suggestion[]> {
    const url = `${BFF_BASE}/api/v1/maps/place/autocomplete/?place_name=${encodeURIComponent(query)}`
    const resp = await this.request("GET", url, { headers: this.bffHeaders() })
    if (resp.status !== 200) throw new ZeptoError(`autocomplete failed: HTTP ${resp.status}`)
    const predictions: RawPrediction[] = JSON.parse(resp.body).predictions ?? []
    return predictions.slice(0, 6).map((p) => {
      const fmt = p.structured_formatting ?? {}
      return {
        place_id: p.place_id,
        description: p.description ?? "",
        main_text: fmt.main_text ?? p.description ?? "",
        secondary_text: fmt.secondary_text ?? "",
      }
    })
  }

  async placeDetails(placeId: string, label = ""): Promise<GeocodeResult | null> {
    const url = `${BFF_BASE}/api/v1/maps/place/details/?place_id=${encodeURIComponent(placeId)}`
    const resp = await this.request("GET", url, { headers: this.bffHeaders() })
    if (resp.status !== 200) throw new ZeptoError(`place details failed: HTTP ${resp.status}`)
    const loc = JSON.parse(resp.body).result?.geometry?.location
    if (!loc) return null
    return { lat: loc.lat, lng: loc.lng, label: label || placeId }
  }

  async geocode(query: string): Promise<GeocodeResult | null> {
    const suggestions = await this.autocomplete(query)
    if (!suggestions.length) return null
    const best = suggestions[0]
    return this.placeDetails(best.place_id, best.description)
  }

  // -- store resolution (the sweep primitive) -------------------------------

  async resolveStore(lat: number, lng: number): Promise<StoreResolution> {
    const position = encodeURIComponent(JSON.stringify({ latitude: lat, longitude: lng }))
    const resp = await this.request("HEAD", WEB_BASE + "/", {
      headers: { Accept: "text/html", Cookie: `user_position=${position}` },
    })
    if (resp.status !== 200) throw new ZeptoError(`serviceability probe failed: HTTP ${resp.status}`)
    return parseServiceability(resp.setCookies)
  }

  // -- product availability -------------------------------------------------

  async productAtStore(pvid: string, storeId: string): Promise<ProductAtStore> {
    // Without a storeId *header* the endpoint returns a stub with
    // outOfStock=true for everything; the query param alone is not enough.
    const url = `${BFF_BASE}/product-assortment-service/api/v2/product-detail?storeId=${encodeURIComponent(storeId)}&productVariantId=${encodeURIComponent(pvid)}`
    const resp = await this.request("GET", url, { headers: { ...this.bffHeaders(), storeId } })
    if (resp.status === 400 || resp.status === 404) return productAtStore("not_carried")
    if (resp.status !== 200) return productAtStore("error")
    return parseProductDetail(JSON.parse(resp.body))
  }

  // -- share links ----------------------------------------------------------

  async resolveShareLink(url: string): Promise<string | null> {
    // A HEAD follows redirects without downloading the ~77 KB product-page body,
    // and the pvid is usually in the final URL. Only fall back to fetching the
    // body when the URL alone doesn't reveal it (e.g. JS-redirect links).
    let resp: BridgeResponse
    try {
      const head = await this.request("HEAD", url, { headers: { Accept: "text/html" } })
      const m = PVID_RE.exec(head.finalUrl)
      if (m) return m[1].toLowerCase()
      resp = await this.request("GET", url, { headers: { Accept: "text/html" } })
    } catch (e) {
      if (e instanceof ZeptoError) return null
      throw e
    }
    const m = PVID_RE.exec(resp.finalUrl) ?? PVID_RE.exec(resp.body.slice(0, 200_000))
    return m ? m[1].toLowerCase() : null
  }
}
