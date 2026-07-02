import { describe, expect, it } from "vitest"

import { ZeptoClient } from "../zepto-client"
import { ZeptoError } from "../types"
import { type Handler, MockHttpBridge, SESSION_COOKIE } from "./mock-bridge"

// Ported from the network half of backend/tests/test_zepto.py. `sleep` is a
// no-op so retry backoff doesn't slow the suite.

const noSleep = () => Promise.resolve()

function client(handler: Handler) {
  const bridge = new MockHttpBridge(handler)
  return { bridge, client: new ZeptoClient({ bridge, sleep: noSleep }) }
}

describe("session handshake", () => {
  it("uses HEAD, not GET, so it skips the 125 KB homepage body", async () => {
    const { bridge, client: c } = client(() => ({ status: 200, setCookies: [SESSION_COOKIE] }))
    await c.ensureSession(true)
    expect(bridge.methods()).toEqual(["HEAD"])
  })

  it("raises ZeptoError (not a raw error) when the IP is blocked", async () => {
    const { client: c } = client(() => ({ status: 403 }))
    await expect(c.ensureSession(true)).rejects.toBeInstanceOf(ZeptoError)
  })

  it("falls back to GET when a cold HEAD is rejected", async () => {
    const { bridge, client: c } = client((req) =>
      req.method === "HEAD" ? { status: 403 } : { status: 200, setCookies: [SESSION_COOKIE] }
    )
    await c.ensureSession(true) // must not throw
    expect(bridge.methods()).toEqual(["HEAD", "GET"])
  })
})

describe("resolveShareLink", () => {
  const PVID = "11111111-1111-1111-1111-111111111111"

  it("uses HEAD when the pvid is already in the redirected URL", async () => {
    const { bridge, client: c } = client((_req, path) => {
      if (path === "/") return { status: 200, setCookies: [SESSION_COOKIE] }
      return { status: 200, body: "body should not be downloaded" }
    })
    const pvid = await c.resolveShareLink(`https://www.zepto.com/pn/foo/pvid/${PVID}`)
    expect(pvid).toBe(PVID)
    const productMethods = bridge.calls.filter((c) => new URL(c.url).pathname !== "/").map((c) => c.method)
    expect(productMethods).toEqual(["HEAD"]) // body never fetched
  })

  it("falls back to the body when the URL alone doesn't reveal the pvid", async () => {
    const PVID2 = "22222222-2222-2222-2222-222222222222"
    const { client: c } = client((req, path) => {
      if (path === "/") return { status: 200, setCookies: [SESSION_COOKIE] }
      if (req.method === "HEAD") return { status: 200 } // nothing in the URL
      return { status: 200, body: `<a href="/pvid/${PVID2}">buy</a>` }
    })
    const pvid = await c.resolveShareLink("https://www.zepto.com/share/abc")
    expect(pvid).toBe(PVID2)
  })
})

describe("resolveStore + productAtStore (cookie flow)", () => {
  it("sends user_position and reads the serviceability set-cookie", async () => {
    let probeCookie = ""
    const serviceability = encodeURIComponent(
      JSON.stringify({
        primaryStore: { serviceable: true, storeId: "store-1", etaInMinutes: 12 },
        storeDetailedInfo: { name: "BLR-Koramangala", city: "Bengaluru" },
      })
    )
    const { client: c } = client((req, path) => {
      if (path === "/" && req.method === "HEAD" && !req.headers?.Cookie?.includes("user_position")) {
        return { status: 200, setCookies: [SESSION_COOKIE] } // handshake
      }
      probeCookie = req.headers?.Cookie ?? ""
      return { status: 200, setCookies: [`serviceability=${serviceability}; Path=/`] }
    })
    const res = await c.resolveStore(12.93, 77.62)
    expect(res.serviceable).toBe(true)
    expect(res.storeId).toBe("store-1")
    expect(res.city).toBe("Bengaluru")
    // The probe carried BOTH the session cookie and user_position.
    expect(probeCookie).toContain("session_id=abc")
    expect(probeCookie).toContain("user_position=")
  })

  it("sends the storeId header (query param alone returns a stub)", async () => {
    let sawStoreIdHeader = false
    const { client: c } = client((req, path) => {
      if (path === "/") return { status: 200, setCookies: [SESSION_COOKIE] }
      sawStoreIdHeader = req.headers?.storeId === "store-9"
      return {
        status: 200,
        body: JSON.stringify({
          fallbackType: "NONE",
          product: { name: "Item", storeProducts: [{ outOfStock: false, discountedSellingPrice: 4500 }] },
        }),
      }
    })
    const res = await c.productAtStore("pvid-1", "store-9")
    expect(sawStoreIdHeader).toBe(true)
    expect(res.status).toBe("in_stock")
    expect(res.price).toBe(45)
  })
})
