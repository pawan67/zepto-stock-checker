import { describe, expect, it } from "vitest"

import { haversineKm, hexGrid } from "../grid"

// Ported from backend/tests/test_grid.py

describe("haversineKm", () => {
  it("matches a known distance", () => {
    // Bengaluru MG Road to Koramangala is ~5km
    const d = haversineKm(12.9758, 77.6045, 12.9352, 77.6245)
    expect(d).toBeGreaterThan(4)
    expect(d).toBeLessThan(6)
  })
})

describe("hexGrid", () => {
  it("covers the circle", () => {
    const pts = hexGrid(12.97, 77.59, 10, 3.0)
    expect(pts.every(([la, ln]) => haversineKm(12.97, 77.59, la, ln) <= 10.01)).toBe(true)
    expect(pts.length).toBeGreaterThan(25)
    expect(pts.length).toBeLessThan(60)
  })

  it("is sorted nearest-first and includes the center", () => {
    const pts = hexGrid(12.97, 77.59, 15, 3.0)
    const dists = pts.map(([la, ln]) => haversineKm(12.97, 77.59, la, ln))
    expect(dists).toEqual([...dists].sort((a, b) => a - b))
    expect(dists[0]).toBeLessThan(0.01)
  })

  it("includes the center even for a tiny radius", () => {
    const pts = hexGrid(28.61, 77.21, 1, 3.0)
    expect(pts.length).toBeGreaterThanOrEqual(1)
  })
})
