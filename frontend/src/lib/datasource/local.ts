// Android data source: everything runs on the phone, over its own IP. No
// backend, no token, no server-side rate limits. Backed by the on-device engine.

import { MAX_RADIUS_KM } from "@/lib/zepto/config"
import { getEngine } from "@/lib/zepto/engine"

import type {
  AppConfig,
  GeocodeResponse,
  PlaceSuggestion,
  ResolveResponse,
} from "@/lib/api"
import type {
  DataSource,
  SearchController,
  SearchEventHandler,
  SearchStartParams,
} from "./types"

export const localDataSource: DataSource = {
  async getConfig(): Promise<AppConfig> {
    // Standalone: never token-gated; the user owns the radius trade-off.
    return { auth_required: false, max_radius_km: MAX_RADIUS_KM }
  },

  async resolveLink(url, coords): Promise<ResolveResponse> {
    return (await getEngine().resolveLink(url, coords)) as unknown as ResolveResponse
  },

  geocode(q): Promise<GeocodeResponse> {
    return getEngine().geocode(q)
  },

  suggestPlaces(q): Promise<{ suggestions: PlaceSuggestion[] }> {
    return getEngine().suggest(q)
  },

  placeDetails(placeId, label): Promise<GeocodeResponse> {
    return getEngine().place(placeId, label)
  },

  search(params: SearchStartParams, onEvent: SearchEventHandler): SearchController {
    const handle = getEngine().search(params, onEvent)
    return { cancel: handle.cancel }
  },
}
