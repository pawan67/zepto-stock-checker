// The on-device engine: wires the ZeptoClient (over the native HTTP bridge) to
// the persisted StoreCache and exposes the same operations the FastAPI backend
// does. LocalDataSource is a thin adapter over this. Logic mirrors
// backend/app/main.py so error messages and behaviour match the web app.

import { SAMPLE_STORE_ID } from "./config"
import { extractPvid, firstUrl, looksLikeZepto } from "./links"
import { NativeHttpBridge } from "./native-bridge"
import { PreferencesPersistence } from "./preferences-persistence"
import { runSearch, toProductInfo, type Emit, type SearchHandle, type SearchParams } from "./search"
import { StoreCache } from "./store-cache"
import { ZeptoError } from "./types"
import { ZeptoClient } from "./zepto-client"

export class LocalEngine {
  private client: ZeptoClient
  private cache: StoreCache
  private ready: Promise<void>

  constructor() {
    this.client = new ZeptoClient({ bridge: new NativeHttpBridge() })
    this.cache = new StoreCache(new PreferencesPersistence())
    this.ready = this.cache.init()
  }

  /** Share link (or pasted share text) → pvid + product card. */
  async resolveLink(
    text: string,
    coords?: { lat: number; lng: number } | null
  ): Promise<{ pvid: string; product: Record<string, unknown> | null }> {
    await this.ready
    const trimmed = text.trim()
    let pvid = extractPvid(trimmed)
    if (!pvid) {
      const url = firstUrl(trimmed)
      if (!url || !looksLikeZepto(url)) {
        throw new Error("That doesn't look like a Zepto product link.")
      }
      pvid = await this.client.resolveShareLink(url)
    }
    if (!pvid) throw new Error("Couldn't find a product id in that link.")

    let storeId = SAMPLE_STORE_ID
    if (coords) {
      try {
        const home = await this.client.resolveStore(coords.lat, coords.lng)
        if (home.serviceable && home.storeId) storeId = home.storeId
      } catch (e) {
        if (!(e instanceof ZeptoError)) throw e
      }
    }
    let product
    try {
      product = await this.client.productAtStore(pvid, storeId)
    } catch (e) {
      if (e instanceof ZeptoError) throw new Error(`Zepto API error: ${e.message}`, { cause: e })
      throw e
    }
    if (product.status === "error") {
      throw new Error("Zepto API error while fetching the product.")
    }
    return { pvid, product: toProductInfo(product) }
  }

  async geocode(q: string): Promise<{ lat: number; lng: number; label: string }> {
    await this.ready
    const result = await this.wrapZepto(() => this.client.geocode(q))
    if (!result) throw new Error("Location not found. Try a pincode or locality name.")
    return result
  }

  async suggest(q: string): Promise<{
    suggestions: Array<{ place_id: string; description: string; main_text: string; secondary_text: string }>
  }> {
    await this.ready
    return { suggestions: await this.wrapZepto(() => this.client.autocomplete(q)) }
  }

  async place(placeId: string, label: string): Promise<{ lat: number; lng: number; label: string }> {
    await this.ready
    const result = await this.wrapZepto(() => this.client.placeDetails(placeId, label))
    if (!result) throw new Error("Couldn't locate that place.")
    return result
  }

  search(params: SearchParams, emit: Emit): SearchHandle {
    // The cache is loaded lazily; gate the search on it, but still return a
    // handle synchronously so the caller can cancel.
    let realHandle: SearchHandle | null = null
    let cancelled = false
    const done = this.ready.then(() => {
      if (cancelled) return
      realHandle = runSearch(this.client, this.cache, params, emit)
      return realHandle.done
    })
    return {
      done,
      cancel: () => {
        cancelled = true
        realHandle?.cancel()
      },
    }
  }

  private async wrapZepto<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (e) {
      if (e instanceof ZeptoError) throw new Error(`Zepto API error: ${e.message}`, { cause: e })
      throw e
    }
  }
}

// One engine per app session so the cache and session cookies persist. Lazily
// built so merely importing this module (e.g. on the web, where it's unused)
// has no side effects.
let engine: LocalEngine | null = null

export function getEngine(): LocalEngine {
  if (!engine) engine = new LocalEngine()
  return engine
}
