import { useCallback, useEffect, useRef, useState } from "react"

import {
  search as startSearch,
  type HomeResult,
  type SearchController,
  type SearchSummary,
  type StoreResult,
} from "@/lib/api"

export interface SearchState {
  phase: "idle" | "searching" | "done" | "error"
  home: HomeResult | null
  results: StoreResult[]
  discovery: { probed: number; failed: number; total: number } | null
  totalStores: number
  summary: SearchSummary | null
  notice: string | null
  error: string | null
}

const INITIAL: SearchState = {
  phase: "idle",
  home: null,
  results: [],
  discovery: null,
  totalStores: 0,
  summary: null,
  notice: null,
  error: null,
}

export interface SearchParams {
  pvid: string
  lat: number
  lng: number
  radiusKm: number
  force?: boolean
}

export function useSearch() {
  const [state, setState] = useState<SearchState>(INITIAL)
  const controllerRef = useRef<SearchController | null>(null)

  const stop = useCallback(() => {
    controllerRef.current?.cancel()
    controllerRef.current = null
  }, [])

  const cancel = useCallback(() => {
    stop()
    setState((s) => (s.phase === "searching" ? { ...s, phase: "done" } : s))
  }, [stop])

  const reset = useCallback(() => {
    stop()
    setState(INITIAL)
  }, [stop])

  useEffect(() => stop, [stop])

  const start = useCallback(
    (params: SearchParams) => {
      stop()
      setState({ ...INITIAL, phase: "searching" })
      // The transport (backend SSE on web, the on-device engine on Android) is
      // chosen inside lib/api.ts; this hook only reduces the event stream.
      controllerRef.current = startSearch(params, (event) => {
        switch (event.type) {
          case "home_result":
            setState((s) => ({ ...s, home: event as unknown as HomeResult }))
            break
          case "discovery_start":
            setState((s) => ({
              ...s,
              discovery: { probed: 0, failed: 0, total: event.points_to_probe as number },
            }))
            break
          case "discovery_progress":
            setState((s) => ({
              ...s,
              discovery: {
                probed: event.probed as number,
                failed: event.failed as number,
                total: event.total as number,
              },
            }))
            break
          case "checking":
            setState((s) => ({ ...s, totalStores: event.total_stores as number }))
            break
          case "store_result":
            setState((s) => ({
              ...s,
              totalStores: Math.max(s.totalStores, s.results.length + 1),
              results: [...s.results, event as unknown as StoreResult],
            }))
            break
          case "notice":
            setState((s) => ({ ...s, notice: event.message as string }))
            break
          case "done":
            setState((s) => ({ ...s, phase: "done", summary: event.summary as SearchSummary }))
            break
          case "error":
            setState((s) => ({ ...s, phase: "error", error: event.message as string }))
            break
        }
      })
    },
    [stop]
  )

  return { state, start, stop, cancel, reset }
}
