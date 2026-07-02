import { Capacitor } from "@capacitor/core"

import { localDataSource } from "./datasource/local"
import type {
  DataSource,
  SearchController,
  SearchEventHandler,
  SearchStartParams,
} from "./datasource/types"

export interface ProductInfo {
  status: "in_stock" | "out_of_stock" | "not_carried" | "error"
  name: string | null
  brand: string | null
  image_url: string | null
  price: number | null
  mrp: number | null
  available_quantity: number | null
}

export interface ResolveResponse {
  pvid: string
  product: ProductInfo
}

export interface GeocodeResponse {
  lat: number
  lng: number
  label: string
}

export interface PlaceSuggestion {
  place_id: string
  description: string
  main_text: string
  secondary_text: string
}

export interface HomeResult {
  serviceable: boolean
  store_name: string | null
  city: string | null
  eta_minutes: number | null
  product: ProductInfo | null
}

export interface StoreResult {
  store: {
    id: string
    name: string | null
    city: string | null
    lat: number
    lng: number
  }
  distance_km: number
  status: ProductInfo["status"]
  price: number | null
  mrp: number | null
}

export interface SearchSummary {
  in_stock: number
  out_of_stock: number
  not_carried: number
  error: number
  stores: number
}

export interface AppConfig {
  auth_required: boolean
  max_radius_km: number
}

export type { SearchController, SearchEventHandler, SearchStartParams }

// -- access token ----------------------------------------------------------
// A private (web) instance is opened via an invite link carrying ?token=…; we
// stash it, strip it from the URL (so it doesn't linger in bookmarks/
// screenshots), and send it on every call. Tokens are a shared-server concept —
// the standalone Android build never uses them.

const TOKEN_KEY = "zf_token"

function initToken(): string | null {
  const url = new URL(window.location.href)
  const fromUrl = url.searchParams.get("token")
  if (fromUrl) {
    localStorage.setItem(TOKEN_KEY, fromUrl)
    url.searchParams.delete("token")
    window.history.replaceState({}, "", url.pathname + url.search + url.hash)
    return fromUrl
  }
  return localStorage.getItem(TOKEN_KEY)
}

let token = initToken()

export function getToken(): string | null {
  return token
}

export function setToken(value: string): void {
  token = value.trim() || null
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function tokenQuery(): string {
  return token ? `&token=${encodeURIComponent(token)}` : ""
}

// -- HTTP data source (web) ------------------------------------------------
// Talks to the FastAPI backend exactly as before. On Android this whole path is
// bypassed for the on-device engine (localDataSource).

async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (token) headers.set("X-App-Token", token)
  const res = await fetch(input, { ...init, headers })
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      detail = (await res.json()).detail ?? detail
    } catch {
      // non-JSON error body
    }
    throw new Error(detail)
  }
  return res.json()
}

const httpDataSource: DataSource = {
  getConfig() {
    return request<AppConfig>("/api/config")
  },

  resolveLink(url, coords) {
    return request<ResolveResponse>("/api/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, lat: coords?.lat, lng: coords?.lng }),
    })
  },

  geocode(q) {
    return request<GeocodeResponse>(`/api/geocode?q=${encodeURIComponent(q)}`)
  },

  suggestPlaces(q, signal) {
    return request<{ suggestions: PlaceSuggestion[] }>(
      `/api/suggest?q=${encodeURIComponent(q)}`,
      { signal }
    )
  },

  placeDetails(placeId, label) {
    return request<GeocodeResponse>(
      `/api/place?place_id=${encodeURIComponent(placeId)}&label=${encodeURIComponent(label)}`
    )
  },

  search({ pvid, lat, lng, radiusKm, force }, onEvent): SearchController {
    const qs = new URLSearchParams({
      pvid,
      lat: String(lat),
      lng: String(lng),
      radius_km: String(radiusKm),
      force: force ? "true" : "false",
    })
    const source = new EventSource(`/api/search?${qs}${tokenQuery()}`)
    // Once a search settles (done/error) we must stop listening, or EventSource
    // auto-reconnects and silently reruns the whole search.
    let settled = false
    source.onmessage = (msg) => {
      const event = JSON.parse(msg.data)
      if (event.type === "done" || event.type === "error") {
        settled = true
        source.close()
      }
      onEvent(event)
    }
    source.onerror = () => {
      if (settled) return
      settled = true
      source.close()
      onEvent({ type: "error", message: "Connection to the server was lost." })
    }
    return {
      cancel: () => {
        settled = true
        source.close()
      },
    }
  },
}

// -- platform selection ----------------------------------------------------

const dataSource: DataSource = Capacitor.isNativePlatform()
  ? localDataSource
  : httpDataSource

export function getConfig(): Promise<AppConfig> {
  return dataSource.getConfig()
}

export function resolveLink(
  url: string,
  coords?: { lat: number; lng: number } | null
): Promise<ResolveResponse> {
  return dataSource.resolveLink(url, coords)
}

export function geocode(q: string): Promise<GeocodeResponse> {
  return dataSource.geocode(q)
}

export function suggestPlaces(
  q: string,
  signal?: AbortSignal
): Promise<{ suggestions: PlaceSuggestion[] }> {
  return dataSource.suggestPlaces(q, signal)
}

export function placeDetails(placeId: string, label: string): Promise<GeocodeResponse> {
  return dataSource.placeDetails(placeId, label)
}

export function search(
  params: SearchStartParams,
  onEvent: SearchEventHandler
): SearchController {
  return dataSource.search(params, onEvent)
}
