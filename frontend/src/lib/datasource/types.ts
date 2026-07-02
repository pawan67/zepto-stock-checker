// The seam that lets one UI codebase run two ways: on the web it hits the
// FastAPI backend (HttpDataSource, defined in lib/api.ts); on Android it runs
// the on-device engine (LocalDataSource). Selected at runtime in lib/api.ts by
// Capacitor.isNativePlatform().

import type {
  AppConfig,
  GeocodeResponse,
  PlaceSuggestion,
  ResolveResponse,
} from "@/lib/api"

export interface SearchStartParams {
  pvid: string
  lat: number
  lng: number
  radiusKm: number
  force?: boolean
}

export type SearchEventHandler = (event: { type: string; [key: string]: unknown }) => void

export interface SearchController {
  cancel: () => void
}

export interface DataSource {
  getConfig(): Promise<AppConfig>
  resolveLink(url: string, coords?: { lat: number; lng: number } | null): Promise<ResolveResponse>
  geocode(q: string): Promise<GeocodeResponse>
  suggestPlaces(q: string, signal?: AbortSignal): Promise<{ suggestions: PlaceSuggestion[] }>
  placeDetails(placeId: string, label: string): Promise<GeocodeResponse>
  /** Start a search; events are pushed to onEvent as they arrive. */
  search(params: SearchStartParams, onEvent: SearchEventHandler): SearchController
}
