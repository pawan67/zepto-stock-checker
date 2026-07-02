// Shared result shapes for the on-device Zepto engine.
// Mirrors the dataclasses in backend/app/zepto.py.

export interface StoreResolution {
  serviceable: boolean
  storeId: string | null
  storeName: string | null
  city: string | null
  etaMinutes: number | null
  // Zepto also names a SECONDARY_STORE it will fulfil from when the primary
  // store lacks an item (longer eta). A product OOS at the primary can be in
  // stock here — so we check both.
  secondaryStoreId: string | null
  secondaryEtaMinutes: number | null
}

export type ProductStatus = "in_stock" | "out_of_stock" | "not_carried" | "error"

export interface ProductAtStore {
  status: ProductStatus
  name: string | null
  brand: string | null
  imageUrl: string | null
  price: number | null
  mrp: number | null
  availableQuantity: number | null
}

export function emptyResolution(): StoreResolution {
  return {
    serviceable: false,
    storeId: null,
    storeName: null,
    city: null,
    etaMinutes: null,
    secondaryStoreId: null,
    secondaryEtaMinutes: null,
  }
}

export function productAtStore(
  status: ProductStatus,
  fields: Partial<ProductAtStore> = {}
): ProductAtStore {
  return {
    status,
    name: null,
    brand: null,
    imageUrl: null,
    price: null,
    mrp: null,
    availableQuantity: null,
    ...fields,
  }
}

export class ZeptoError extends Error {}
