import { describe, expect, it } from "vitest"

import { runSearch, type SearchEvent } from "../search"
import { StoreCache } from "../store-cache"
import {
  type ProductAtStore,
  type StoreResolution,
  emptyResolution,
  productAtStore,
} from "../types"
import { type ZeptoClient } from "../zepto-client"

// Ported from backend/tests/test_search.py. The whole-instance probe budget is
// gone on device, so those three budget tests become one "full sweep" check;
// the two secondary-store correctness tests carry over verbatim.

const PVID = "0059ff6a-7eb0-477a-a7f5-69256f2c444b"

function resolution(over: Partial<StoreResolution>): StoreResolution {
  return { ...emptyResolution(), ...over }
}

async function collect(client: ZeptoClient, cache: StoreCache, params: {
  pvid: string
  lat: number
  lng: number
  radiusKm: number
  force?: boolean
}): Promise<SearchEvent[]> {
  const events: SearchEvent[] = []
  const handle = runSearch(client, cache, params, (e) => events.push(e))
  await handle.done
  return events
}

// Every coordinate is serviceable by a distinct store; nothing is in stock, so
// a search always proceeds to the discovery sweep.
class FakeClient {
  resolveCalls = 0
  productCalls = 0
  async resolveStore(lat: number, lng: number): Promise<StoreResolution> {
    this.resolveCalls += 1
    return resolution({
      serviceable: true,
      storeId: `s-${lat.toFixed(3)}-${lng.toFixed(3)}`,
      storeName: "Store",
      city: "City",
      etaMinutes: 10,
    })
  }
  async productAtStore(): Promise<ProductAtStore> {
    this.productCalls += 1
    return productAtStore("out_of_stock")
  }
}

describe("runSearch", () => {
  it("sweeps the whole circle when nothing is in stock", async () => {
    const client = new FakeClient()
    const events = await collect(client as unknown as ZeptoClient, new StoreCache(), {
      pvid: PVID,
      lat: 12.97,
      lng: 77.59,
      radiusKm: 10,
    })
    expect(client.resolveCalls).toBeGreaterThan(4) // home + many probes
    expect(events.some((e) => e.type === "done")).toBe(true)
  })

  it("skips the sweep when the item is in stock at home", async () => {
    class HomeInStock extends FakeClient {
      async productAtStore(): Promise<ProductAtStore> {
        return productAtStore("in_stock", { price: 100 })
      }
    }
    const client = new HomeInStock()
    const events = await collect(client as unknown as ZeptoClient, new StoreCache(), {
      pvid: PVID,
      lat: 12.97,
      lng: 77.59,
      radiusKm: 10,
    })
    expect(client.resolveCalls).toBe(1) // only the user's own location
    const home = events.find((e) => e.type === "home_result") as unknown as {
      product: { status: string }
      eta_minutes: number
    }
    expect(home.product.status).toBe("in_stock")
  })

  // The user's bug: OOS at the primary store, in stock at the secondary Zepto
  // serves the same address from — must report in stock, with the right eta.
  it("reports secondary-store stock at home", async () => {
    const PRIMARY = "11111111-1111-1111-1111-111111111111"
    const SECONDARY = "22222222-2222-2222-2222-222222222222"
    class SecondaryStoreClient {
      async resolveStore(): Promise<StoreResolution> {
        return resolution({
          serviceable: true,
          storeId: PRIMARY,
          storeName: "Primary",
          city: "City",
          etaMinutes: 9,
          secondaryStoreId: SECONDARY,
          secondaryEtaMinutes: 27,
        })
      }
      async productAtStore(_pvid: string, storeId: string): Promise<ProductAtStore> {
        if (storeId === SECONDARY) return productAtStore("in_stock", { price: 993, availableQuantity: 2 })
        return productAtStore("out_of_stock", { availableQuantity: 0 })
      }
    }
    const events = await collect(new SecondaryStoreClient() as unknown as ZeptoClient, new StoreCache(), {
      pvid: PVID,
      lat: 19.42,
      lng: 72.82,
      radiusKm: 5,
    })
    const home = events.find((e) => e.type === "home_result") as unknown as {
      product: { status: string }
      eta_minutes: number
    }
    expect(home.product.status).toBe("in_stock")
    expect(home.eta_minutes).toBe(27) // the store that actually has it
  })

  // A store that only appears as the SECONDARY for swept points must still be
  // discovered, checked once (deduped), and reported in stock.
  it("checks secondary stores discovered during the sweep", async () => {
    const SWEEP_SECONDARY = "sweep-secondary"
    class SweepSecondaryClient {
      async resolveStore(lat: number, lng: number): Promise<StoreResolution> {
        if (Number(lat.toFixed(4)) === 12.97 && Number(lng.toFixed(4)) === 77.59) {
          return resolution({ serviceable: true, storeId: "home-primary", storeName: "Home", city: "City", etaMinutes: 5 })
        }
        return resolution({
          serviceable: true,
          storeId: `p-${lat.toFixed(3)}-${lng.toFixed(3)}`,
          storeName: "P",
          city: "City",
          etaMinutes: 10,
          secondaryStoreId: SWEEP_SECONDARY,
          secondaryEtaMinutes: 30,
        })
      }
      async productAtStore(_pvid: string, storeId: string): Promise<ProductAtStore> {
        if (storeId === SWEEP_SECONDARY) return productAtStore("in_stock", { price: 100, availableQuantity: 1 })
        return productAtStore("out_of_stock")
      }
    }
    const events = await collect(new SweepSecondaryClient() as unknown as ZeptoClient, new StoreCache(), {
      pvid: PVID,
      lat: 12.97,
      lng: 77.59,
      radiusKm: 6,
    })
    const inStock = events.filter((e) => e.type === "store_result" && e.status === "in_stock")
    expect(inStock.length).toBe(1) // the shared secondary, checked exactly once
    expect((inStock[0].store as { id: string }).id).toBe(SWEEP_SECONDARY)
  })
})
