// Pure parsers for Zepto responses. Kept free of any I/O so they can be tested
// exactly like backend/tests/test_zepto.py. Ports _parse_serviceability and
// _parse_product_detail from backend/app/zepto.py.

import { CDN_BASE } from "./config"
import {
  type ProductAtStore,
  type StoreResolution,
  ZeptoError,
  emptyResolution,
  productAtStore,
} from "./types"

/**
 * Read store resolution from the `serviceability=` set-cookie.
 *
 * The cookie names a `primaryStore` and (often) a `secondaryStore` that Zepto
 * will also fulfil this address from. We surface both: an item out of stock at
 * the primary can still be in stock at the secondary (longer eta).
 */
export function parseServiceability(setCookies: string[]): StoreResolution {
  for (const setCookie of setCookies) {
    if (!setCookie.startsWith("serviceability=")) continue
    const raw = setCookie.split(";", 1)[0].split(/=(.*)/s)[1]
    const data = JSON.parse(decodeURIComponent(raw))
    const primary = data.primaryStore ?? {}
    const secondary = data.secondaryStore ?? {}
    const info = data.storeDetailedInfo ?? {}
    if (!(primary.serviceable && primary.storeId)) {
      return emptyResolution()
    }
    const hasSecondary = Boolean(secondary.serviceable && secondary.storeId)
    return {
      serviceable: true,
      storeId: primary.storeId,
      storeName: info.name ?? null,
      city: info.city ?? null,
      etaMinutes: primary.etaInMinutes ?? null,
      secondaryStoreId: hasSecondary ? secondary.storeId : null,
      secondaryEtaMinutes: hasSecondary ? (secondary.etaInMinutes ?? null) : null,
    }
  }
  throw new ZeptoError("no serviceability cookie in probe response")
}

interface RawStoreProduct {
  outOfStock?: boolean
  availableQuantity?: number
  discountedSellingPrice?: number
  superSaverSellingPrice?: number
  mrp?: number
  productVariant?: { images?: { path: string }[]; mrp?: number }
}

interface RawProductDetail {
  fallbackType?: string
  product?: { name?: string; brand?: string; storeProducts?: RawStoreProduct[] }
}

/**
 * Parse a 200 product-detail body into a ProductAtStore.
 *
 * `fallbackType` != "NONE" means the requested store doesn't carry this
 * variant — Zepto returns a fallback/sample store's data (with a bogus
 * `outOfStock: true`). Report `not_carried` instead of trusting that flag,
 * otherwise a store that simply doesn't stock the item looks "out of stock".
 */
export function parseProductDetail(data: RawProductDetail): ProductAtStore {
  if ((data.fallbackType ?? "NONE") !== "NONE") {
    return productAtStore("not_carried", { name: data.product?.name ?? null })
  }
  const product = data.product ?? {}
  const storeProducts = product.storeProducts ?? []
  if (storeProducts.length === 0) {
    return productAtStore("not_carried", { name: product.name ?? null })
  }
  const sp = storeProducts[0]
  const variant = sp.productVariant ?? {}
  const images = variant.images ?? []
  const imageUrl = images.length ? `${CDN_BASE}/${images[0].path}` : null
  const pricePaise = sp.discountedSellingPrice || sp.superSaverSellingPrice
  const mrpPaise = sp.mrp || variant.mrp
  return productAtStore(sp.outOfStock ? "out_of_stock" : "in_stock", {
    name: product.name ?? null,
    brand: product.brand ?? null,
    imageUrl,
    price: pricePaise ? pricePaise / 100 : null,
    mrp: mrpPaise ? mrpPaise / 100 : null,
    availableQuantity: sp.availableQuantity ?? null,
  })
}
