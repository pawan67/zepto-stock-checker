import { describe, expect, it } from "vitest"

import { parseProductDetail, parseServiceability } from "../parse"
import { ZeptoError } from "../types"

// Ported from backend/tests/test_zepto.py (the pure-parser half)

function serviceabilityCookie(payload: unknown): string {
  return `serviceability=${encodeURIComponent(JSON.stringify(payload))}; Path=/; HttpOnly`
}

describe("parseServiceability", () => {
  it("extracts primary and secondary stores", () => {
    const cookie = serviceabilityCookie({
      primaryStore: { serviceable: true, storeId: "primary-1", etaInMinutes: 9 },
      secondaryStore: { serviceable: true, storeId: "secondary-2", etaInMinutes: 27 },
      storeDetailedInfo: { name: "MUM-Sainath Nagar", city: "Mumbai" },
    })
    const res = parseServiceability(["other=x", cookie])
    expect(res.serviceable).toBe(true)
    expect(res.storeId).toBe("primary-1")
    expect(res.storeName).toBe("MUM-Sainath Nagar")
    expect(res.etaMinutes).toBe(9)
    expect(res.secondaryStoreId).toBe("secondary-2")
    expect(res.secondaryEtaMinutes).toBe(27)
  })

  it("handles a resolution without a secondary", () => {
    const cookie = serviceabilityCookie({
      primaryStore: { serviceable: true, storeId: "primary-1", etaInMinutes: 10 },
      storeDetailedInfo: { name: "Store", city: "City" },
    })
    const res = parseServiceability([cookie])
    expect(res.storeId).toBe("primary-1")
    expect(res.secondaryStoreId).toBeNull()
    expect(res.secondaryEtaMinutes).toBeNull()
  })

  it("ignores an unserviceable secondary", () => {
    const cookie = serviceabilityCookie({
      primaryStore: { serviceable: true, storeId: "primary-1", etaInMinutes: 10 },
      secondaryStore: { serviceable: false, storeId: "secondary-2", etaInMinutes: 40 },
    })
    expect(parseServiceability([cookie]).secondaryStoreId).toBeNull()
  })

  it("reports unserviceable when the primary is not serviceable", () => {
    const cookie = serviceabilityCookie({ primaryStore: { serviceable: false } })
    const res = parseServiceability([cookie])
    expect(res.serviceable).toBe(false)
    expect(res.storeId).toBeNull()
  })

  it("throws when there is no serviceability cookie", () => {
    expect(() => parseServiceability(["session_id=x; Path=/"])).toThrow(ZeptoError)
  })
})

describe("parseProductDetail", () => {
  it("treats a fallback response as not_carried", () => {
    const data = {
      fallbackType: "PRODUCT_VARIANT_ID",
      product: {
        name: "Nourish You Plant Protein",
        storeProducts: [{ outOfStock: true, availableQuantity: 0, discountedSellingPrice: 96400 }],
      },
    }
    const res = parseProductDetail(data)
    expect(res.status).toBe("not_carried")
    expect(res.name).toBe("Nourish You Plant Protein")
  })

  it("reads an in-stock product with prices in rupees", () => {
    const data = {
      fallbackType: "NONE",
      product: {
        name: "X",
        brand: "B",
        storeProducts: [
          { outOfStock: false, availableQuantity: 2, discountedSellingPrice: 99300, mrp: 100000 },
        ],
      },
    }
    const res = parseProductDetail(data)
    expect(res.status).toBe("in_stock")
    expect(res.price).toBe(993.0)
    expect(res.mrp).toBe(1000.0)
    expect(res.availableQuantity).toBe(2)
  })

  it("reports out_of_stock when the store carries it but has none", () => {
    const data = {
      fallbackType: "NONE",
      product: { name: "X", storeProducts: [{ outOfStock: true, availableQuantity: 0, discountedSellingPrice: 5000 }] },
    }
    expect(parseProductDetail(data).status).toBe("out_of_stock")
  })

  it("treats empty storeProducts as not_carried", () => {
    const data = { fallbackType: "NONE", product: { name: "X", storeProducts: [] } }
    expect(parseProductDetail(data).status).toBe("not_carried")
  })
})
