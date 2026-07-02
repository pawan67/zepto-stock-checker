// Cross-platform "where am I". On the web this is the browser Geolocation API;
// on Android the WebView's navigator.geolocation isn't reliably bridged to
// native, so we go through @capacitor/geolocation (which drives the OS prompt).

import { Capacitor } from "@capacitor/core"

export interface Coords {
  lat: number
  lng: number
}

export function geolocationSupported(): boolean {
  return Capacitor.isNativePlatform() || !!navigator.geolocation
}

export async function getCurrentPosition(): Promise<Coords> {
  if (Capacitor.isNativePlatform()) {
    const { Geolocation } = await import("@capacitor/geolocation")
    const perm = await Geolocation.requestPermissions()
    if (perm.location === "denied" && perm.coarseLocation === "denied") {
      throw new Error("Location permission denied")
    }
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10_000 })
    return { lat: pos.coords.latitude, lng: pos.coords.longitude }
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(e),
      { enableHighAccuracy: true, timeout: 10_000 }
    )
  })
}
