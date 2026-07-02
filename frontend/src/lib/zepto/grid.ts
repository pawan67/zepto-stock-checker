// Geo helpers: haversine distance and hex probe grids.
// Direct port of backend/app/grid.py.

const EARTH_RADIUS_KM = 6371.0
export const KM_PER_DEG_LAT = 110.574

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const p1 = (lat1 * Math.PI) / 180
  const p2 = (lat2 * Math.PI) / 180
  const dp = ((lat2 - lat1) * Math.PI) / 180
  const dl = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a))
}

export type Point = [number, number]

/**
 * Hexagonally packed points covering a circle, sorted nearest-first.
 * Includes the center point itself.
 */
export function hexGrid(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  spacingKm: number
): Point[] {
  const kmPerDegLng = KM_PER_DEG_LAT * Math.cos((centerLat * Math.PI) / 180)
  const rowStepKm = (spacingKm * Math.sqrt(3)) / 2
  const points: Point[] = []
  const nRows = Math.trunc(radiusKm / rowStepKm) + 1
  for (let row = -nRows; row <= nRows; row++) {
    const yKm = row * rowStepKm
    const xOffset = row % 2 !== 0 ? spacingKm / 2 : 0.0
    const nCols = Math.trunc(radiusKm / spacingKm) + 1
    for (let col = -nCols; col <= nCols; col++) {
      const xKm = col * spacingKm + xOffset
      if (Math.hypot(xKm, yKm) > radiusKm) continue
      points.push([
        centerLat + yKm / KM_PER_DEG_LAT,
        centerLng + xKm / kmPerDegLng,
      ])
    }
  }
  points.sort(
    (a, b) =>
      haversineKm(centerLat, centerLng, a[0], a[1]) -
      haversineKm(centerLat, centerLng, b[0], b[1])
  )
  return points
}
