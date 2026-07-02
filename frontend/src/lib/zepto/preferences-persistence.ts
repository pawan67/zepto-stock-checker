// Snapshot the store cache into Capacitor Preferences (Android SharedPreferences)
// as a single JSON blob. Per-device volumes are small, so this is plenty; it can
// be swapped for @capacitor/filesystem later without touching StoreCache.

import { Preferences } from "@capacitor/preferences"

import type { CachePersistence, CacheSnapshot } from "./store-cache"

const KEY = "zepto_store_cache_v1"

export class PreferencesPersistence implements CachePersistence {
  async load(): Promise<CacheSnapshot | null> {
    const { value } = await Preferences.get({ key: KEY })
    if (!value) return null
    try {
      return JSON.parse(value) as CacheSnapshot
    } catch {
      return null
    }
  }

  async save(snapshot: CacheSnapshot): Promise<void> {
    await Preferences.set({ key: KEY, value: JSON.stringify(snapshot) })
  }
}
