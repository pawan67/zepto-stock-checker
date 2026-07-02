import { describe, expect, it } from "vitest"

import { StoreCache } from "../store-cache"

// Ported from backend/tests/test_store_cache.py

describe("StoreCache", () => {
  it("records and finds a store", () => {
    const cache = new StoreCache()
    const store = cache.recordProbe(12.97, 77.59, "store-1", "BLR-TEST", "Bengaluru")
    expect(store?.id).toBe("store-1")
    expect(cache.storesWithin(12.97, 77.59, 5).map((s) => s.id)).toEqual(["store-1"])
    expect(cache.storesWithin(13.5, 77.59, 5)).toEqual([])
  })

  it("updates the centroid on repeat probes", () => {
    const cache = new StoreCache()
    cache.recordProbe(12.96, 77.59, "store-1")
    const store = cache.recordProbe(12.98, 77.59, "store-1")
    expect(Math.abs((store?.lat ?? 0) - 12.97)).toBeLessThan(1e-9)
    expect(store?.lat).toBe(cache.storesWithin(12.97, 77.59, 5)[0].lat)
  })

  it("tracks fresh probe coverage", () => {
    const cache = new StoreCache()
    expect(cache.hasFreshProbeNear(12.97, 77.59, 2.0)).toBe(false)
    cache.recordProbe(12.97, 77.59, null) // unserviceable probe
    expect(cache.hasFreshProbeNear(12.97, 77.59, 2.0)).toBe(true)
    expect(cache.hasFreshProbeNear(12.975, 77.59, 2.0)).toBe(true) // ~0.5km away
    expect(cache.hasFreshProbeNear(13.1, 77.59, 2.0)).toBe(false) // ~14km away
  })

  it("recordStore adds a store without marking coverage", () => {
    const cache = new StoreCache()
    const store = cache.recordStore(12.97, 77.59, "sec-1", "BLR-SEC", "Bengaluru")
    expect(store?.id).toBe("sec-1")
    expect(cache.storesWithin(12.97, 77.59, 5).map((s) => s.id)).toEqual(["sec-1"])
    // recordStore does not write a probed point
    expect(cache.hasFreshProbeNear(12.97, 77.59, 2.0)).toBe(false)
    expect(cache.stats().probes).toBe(0)
  })

  it("recordStore ignores a missing id", () => {
    const cache = new StoreCache()
    expect(cache.recordStore(12.97, 77.59, null)).toBeNull()
  })
})
