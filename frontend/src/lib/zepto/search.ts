// Search orchestrator: home check → store discovery sweep → per-store stock
// checks. Port of backend/app/search.py. Instead of yielding SSE events over a
// queue, it calls `emit` directly as results arrive — there's no server hop on
// device, so the React hook subscribes to this straight away.
//
// The whole-instance probe/search budgets from the server version are gone:
// standalone, each device only ever spends its own quota against its own IP.

import { GRID_SPACING_KM, PROBE_COVERAGE_KM } from "./config"
import { haversineKm, hexGrid } from "./grid"
import { StoreCache, type Store } from "./store-cache"
import { type ProductAtStore } from "./types"
import { ZeptoError } from "./types"
import { type ZeptoClient } from "./zepto-client"

export interface SearchEvent {
  type: string
  [key: string]: unknown
}

export type Emit = (event: SearchEvent) => void

export interface SearchParams {
  pvid: string
  lat: number
  lng: number
  radiusKm: number
  force?: boolean
}

export interface SearchHandle {
  done: Promise<void>
  cancel: () => void
}

/** Convert the engine's camelCase product to the snake_case shape the existing
 * frontend components already consume (image_url, available_quantity, …). */
export function toProductInfo(p: ProductAtStore | null): Record<string, unknown> | null {
  if (!p) return null
  return {
    status: p.status,
    name: p.name,
    brand: p.brand,
    image_url: p.imageUrl,
    price: p.price,
    mrp: p.mrp,
    available_quantity: p.availableQuantity,
  }
}

export function runSearch(
  client: ZeptoClient,
  cache: StoreCache,
  params: SearchParams,
  emit: Emit
): SearchHandle {
  const { pvid, lat, lng, radiusKm, force = false } = params
  const checked = new Set<string>()
  const checkTasks: Promise<void>[] = []
  const counts: Record<string, number> = {
    in_stock: 0,
    out_of_stock: 0,
    not_carried: 0,
    error: 0,
    stores: 0,
  }
  let aborted = false

  const safeEmit: Emit = (event) => {
    if (!aborted) emit(event)
  }

  async function checkStore(store: Store): Promise<void> {
    const distance = haversineKm(lat, lng, store.lat, store.lng)
    let result: ProductAtStore | null
    try {
      result = await client.productAtStore(pvid, store.id)
    } catch (e) {
      if (!(e instanceof ZeptoError)) throw e
      result = null
    }
    const status = result ? result.status : "error"
    counts[status] = (counts[status] ?? 0) + 1
    safeEmit({
      type: "store_result",
      store,
      distance_km: Math.round(distance * 10) / 10,
      status,
      price: result ? result.price : null,
      mrp: result ? result.mrp : null,
    })
  }

  function startCheck(store: Store): void {
    if (checked.has(store.id)) return
    checked.add(store.id)
    counts.stores += 1
    checkTasks.push(checkStore(store))
  }

  async function probePoint(
    plat: number,
    plng: number,
    progress: { probed: number; failed: number; total: number }
  ): Promise<void> {
    let res
    try {
      res = await client.resolveStore(plat, plng)
    } catch (e) {
      if (!(e instanceof ZeptoError)) throw e
      progress.failed += 1
      progress.probed += 1
      if (progress.probed % 5 === 0 || progress.probed === progress.total) {
        safeEmit({ type: "discovery_progress", ...progress })
      }
      return
    }
    progress.probed += 1
    if (progress.probed % 5 === 0 || progress.probed === progress.total) {
      safeEmit({ type: "discovery_progress", ...progress })
    }
    // The probe point is inside the radius, so this store serves the search
    // area even if its (approximate) centroid lands slightly outside.
    const store = cache.recordProbe(plat, plng, res.storeId, res.storeName, res.city)
    if (store) startCheck(store)
    // The secondary store Zepto also fulfils this point from may stock items the
    // primary doesn't. Remember it at the probe point and check it too.
    if (res.secondaryStoreId) {
      const secondary = cache.recordStore(plat, plng, res.secondaryStoreId)
      if (secondary) startCheck(secondary)
    }
  }

  async function mainFlow(): Promise<void> {
    try {
      // 1. The user's own location.
      const home = await client.resolveStore(lat, lng)
      let homeProduct: ProductAtStore | null = null
      let homeEta = home.etaMinutes
      if (home.serviceable && home.storeId) {
        checked.add(home.storeId)
        cache.recordProbe(lat, lng, home.storeId, home.storeName, home.city)
        homeProduct = await client.productAtStore(pvid, home.storeId)
        // A product OOS/not-carried at the primary can be in stock at the
        // secondary (longer eta). Check it so we don't report a deliverable
        // item as OOS.
        if (home.secondaryStoreId && (homeProduct === null || homeProduct.status !== "in_stock")) {
          checked.add(home.secondaryStoreId)
          const alt = await client.productAtStore(pvid, home.secondaryStoreId)
          if (alt.status === "in_stock") {
            homeProduct = alt
            homeEta = home.secondaryEtaMinutes
          }
        }
      }
      safeEmit({
        type: "home_result",
        serviceable: home.serviceable,
        city: home.city,
        store_name: home.storeName,
        eta_minutes: homeEta,
        product: toProductInfo(homeProduct),
      })

      // Available right here — no need to sweep unless explicitly asked.
      if (homeProduct && homeProduct.status === "in_stock" && !force) {
        safeEmit({ type: "done", summary: { ...counts } })
        return
      }
      if (aborted) return

      // 2. Stock checks for already-known stores start immediately...
      // (one grid cell of margin: a store just outside still serves the rim)
      for (const store of cache.storesWithin(lat, lng, radiusKm + GRID_SPACING_KM)) {
        startCheck(store)
      }

      // 3. ...while undiscovered parts of the circle are swept in parallel.
      const toProbe = hexGrid(lat, lng, radiusKm, GRID_SPACING_KM).filter(
        ([plat, plng]) => !cache.hasFreshProbeNear(plat, plng, PROBE_COVERAGE_KM)
      )
      const progress = { probed: 0, failed: 0, total: toProbe.length }
      safeEmit({
        type: "discovery_start",
        points_to_probe: toProbe.length,
        cached_stores: counts.stores,
      })
      if (toProbe.length) {
        await Promise.all(toProbe.map(([plat, plng]) => probePoint(plat, plng, progress)))
      }
      if (aborted) return

      safeEmit({ type: "checking", total_stores: counts.stores })
      await Promise.all(checkTasks)
      safeEmit({ type: "done", summary: { ...counts } })
    } catch {
      safeEmit({
        type: "error",
        message: "Search failed — Zepto may be down or blocking this device.",
      })
    } finally {
      void cache.flush()
    }
  }

  const done = mainFlow()
  return {
    done,
    cancel: () => {
      aborted = true
    },
  }
}
