// Extract the Zepto product variant id (pvid) from shared links.
// Direct port of backend/app/links.py.

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
export const PVID_RE = new RegExp(`/pvid/(${UUID})`)
const UUID_RE = new RegExp(UUID)

const ZEPTO_HOSTS = ["zepto.com", "zeptonow.com", "zepto.app.link", "app.link"]

/** Pull a pvid out of a URL or pasted text without any network calls. */
export function extractPvid(text: string): string | null {
  const m = PVID_RE.exec(text)
  if (m) return m[1].toLowerCase()
  // Branch.io deep links carry the id in deep_link_value / $deeplink_path etc.
  let params: URLSearchParams
  try {
    params = new URL(text.trim()).searchParams
  } catch {
    return null
  }
  for (const value of params.values()) {
    const um = UUID_RE.exec(value)
    if (um && !value.includes("/pvid/")) return um[0].toLowerCase()
  }
  return null
}

/** Find the first http(s) URL in a pasted share blob. */
export function firstUrl(text: string): string | null {
  const m = /https?:\/\/\S+/.exec(text)
  return m ? m[0].replace(/[.,;)"']+$/, "") : null
}

export function looksLikeZepto(url: string): boolean {
  let host = ""
  try {
    host = (new URL(url).hostname || "").toLowerCase()
  } catch {
    return false
  }
  return ZEPTO_HOSTS.some((h) => host === h || host.endsWith("." + h))
}
