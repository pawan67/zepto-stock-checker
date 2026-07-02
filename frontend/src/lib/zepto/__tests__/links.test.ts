import { describe, expect, it } from "vitest"

import { extractPvid, firstUrl, looksLikeZepto } from "../links"

// Ported from backend/tests/test_links.py

const PVID = "579bf27b-6d7a-4aa8-83d2-2d3455e515d8"

describe("extractPvid", () => {
  it("reads a web url", () => {
    expect(extractPvid(`https://www.zepto.com/pn/amul-rabri-cup/pvid/${PVID}`)).toBe(PVID)
  })

  it("reads a legacy zeptonow url with a query", () => {
    expect(extractPvid(`https://www.zeptonow.com/pn/x/pvid/${PVID}?utm=share`)).toBe(PVID)
  })

  it("reads a pvid out of a pasted share blob", () => {
    const text = `Check this out on Zepto! https://www.zepto.com/pn/amul-rabri-cup/pvid/${PVID} \u{1f6d2}`
    expect(extractPvid(text)).toBe(PVID)
    expect(firstUrl(text)).toBe(`https://www.zepto.com/pn/amul-rabri-cup/pvid/${PVID}`)
  })

  it("reads a Branch deep-link value", () => {
    const url = `https://zepto.app.link/abc?deep_link_value=${PVID}&pid=share`
    expect(extractPvid(url)).toBe(PVID)
  })

  it("normalizes to lowercase", () => {
    expect(extractPvid(`https://www.zepto.com/pn/x/pvid/${PVID.toUpperCase()}`)).toBe(PVID)
  })

  it("returns null when there is no pvid", () => {
    expect(extractPvid("https://www.zepto.com/")).toBeNull()
    expect(extractPvid("hello")).toBeNull()
  })
})

describe("looksLikeZepto", () => {
  it("recognizes zepto hosts and rejects others", () => {
    expect(looksLikeZepto("https://zepto.app.link/abc")).toBe(true)
    expect(looksLikeZepto("https://www.zeptonow.com/pn/x")).toBe(true)
    expect(looksLikeZepto("https://example.com/pvid/abc")).toBe(false)
  })
})
