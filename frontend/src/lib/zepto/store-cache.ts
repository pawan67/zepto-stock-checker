// On-device cache of discovered dark stores and probed coordinates. Port of
// backend/app/store_cache.py, but held in memory (per-device volumes are small
// — hundreds to low-thousands of probes) and snapshotted through a pluggable
// persistence backend instead of SQLite. Query semantics are identical.

import {
  SERVICEABLE_PROBE_TTL_DAYS,
  UNSERVICEABLE_PROBE_TTL_DAYS,
} from "./config"
import { haversineKm } from "./grid"

export interface Store {
  id: string
  name: string | null
  city: string | null
  lat: number
  lng: number
}

interface StoreRow extends Store {
  probeCount: number
  discoveredAt: string
  lastSeenAt: string
}

interface ProbedPoint {
  lat: number
  lng: number
  storeId: string | null
  serviceable: boolean
  probedAt: string
}

export interface CacheSnapshot {
  stores: StoreRow[]
  probes: ProbedPoint[]
}

export interface CachePersistence {
  load(): Promise<CacheSnapshot | null>
  save(snapshot: CacheSnapshot): Promise<void>
}

const DAY_MS = 86_400_000

function publicStore(row: StoreRow): Store {
  return { id: row.id, name: row.name, city: row.city, lat: row.lat, lng: row.lng }
}

export class StoreCache {
  private stores = new Map<string, StoreRow>()
  private probes: ProbedPoint[] = []
  private persistence?: CachePersistence
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private dirty = false

  constructor(persistence?: CachePersistence) {
    this.persistence = persistence
  }

  /** Load any persisted snapshot. Safe to call once at startup. */
  async init(): Promise<void> {
    if (!this.persistence) return
    const snap = await this.persistence.load()
    if (!snap) return
    this.stores = new Map(snap.stores.map((s) => [s.id, s]))
    this.probes = snap.probes
  }

  private now(): string {
    return new Date().toISOString()
  }

  storesWithin(lat: number, lng: number, radiusKm: number): Store[] {
    const out: Store[] = []
    for (const row of this.stores.values()) {
      if (haversineKm(lat, lng, row.lat, row.lng) <= radiusKm) out.push(publicStore(row))
    }
    return out
  }

  /** True if the point is already covered by a recent probe. */
  hasFreshProbeNear(lat: number, lng: number, withinKm: number): boolean {
    const now = Date.now()
    const cutoffOk = now - SERVICEABLE_PROBE_TTL_DAYS * DAY_MS
    const cutoffEmpty = now - UNSERVICEABLE_PROBE_TTL_DAYS * DAY_MS
    for (const p of this.probes) {
      if (haversineKm(lat, lng, p.lat, p.lng) > withinKm) continue
      const ts = Date.parse(p.probedAt)
      if (ts >= (p.serviceable ? cutoffOk : cutoffEmpty)) return true
    }
    return false
  }

  private upsertStore(
    lat: number,
    lng: number,
    storeId: string,
    storeName: string | null,
    city: string | null,
    now: string
  ): Store {
    const row = this.stores.get(storeId)
    if (row) {
      // Running centroid of all probe points that hit this store approximates
      // the store's real location.
      const n = row.probeCount
      row.lat = (row.lat * n + lat) / (n + 1)
      row.lng = (row.lng * n + lng) / (n + 1)
      row.probeCount = n + 1
      row.lastSeenAt = now
      if (storeName != null) row.name = storeName
      if (city != null) row.city = city
      return publicStore(row)
    }
    const fresh: StoreRow = {
      id: storeId,
      name: storeName,
      city,
      lat,
      lng,
      probeCount: 1,
      discoveredAt: now,
      lastSeenAt: now,
    }
    this.stores.set(storeId, fresh)
    return publicStore(fresh)
  }

  /** Record a probe result; returns the (possibly new) store if serviceable. */
  recordProbe(
    lat: number,
    lng: number,
    storeId: string | null,
    storeName: string | null = null,
    city: string | null = null
  ): Store | null {
    const now = this.now()
    this.probes.push({ lat, lng, storeId, serviceable: Boolean(storeId), probedAt: now })
    const store = storeId ? this.upsertStore(lat, lng, storeId, storeName, city, now) : null
    this.scheduleSave()
    return store
  }

  /**
   * Remember a store seen near (lat, lng) WITHOUT recording a probe point.
   * Used for the secondary/fulfilment store named alongside a probe's primary.
   */
  recordStore(
    lat: number,
    lng: number,
    storeId: string | null,
    storeName: string | null = null,
    city: string | null = null
  ): Store | null {
    if (!storeId) return null
    const store = this.upsertStore(lat, lng, storeId, storeName, city, this.now())
    this.scheduleSave()
    return store
  }

  stats(): { stores: number; probes: number } {
    return { stores: this.stores.size, probes: this.probes.length }
  }

  private snapshot(): CacheSnapshot {
    return { stores: [...this.stores.values()], probes: this.probes }
  }

  private scheduleSave(): void {
    this.dirty = true
    if (!this.persistence || this.saveTimer) return
    // Coalesce the flurry of writes during a sweep into one persist.
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.flush()
    }, 400)
  }

  /** Persist immediately (e.g. when a search finishes). */
  async flush(): Promise<void> {
    if (!this.persistence || !this.dirty) return
    this.dirty = false
    await this.persistence.save(this.snapshot())
  }
}
