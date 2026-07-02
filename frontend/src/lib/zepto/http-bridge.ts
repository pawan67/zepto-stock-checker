// The seam that lets the on-device engine make raw HTTP calls the way the
// backend's httpx client does — crucially, WITHOUT browser CORS and WITH access
// to Set-Cookie response headers (which WebView JS can never read).
//
// The native side (see android ZeptoHttp plugin) is deliberately *stateless*:
// it does one HTTP request and hands back status + headers + body, touching no
// cookies. All cookie state lives here in TS (CookieJar), mirroring how the
// Python httpx.AsyncClient owns its jar. That keeps every bit of Zepto logic in
// one language and fully testable with a MockHttpBridge.

export interface BridgeRequest {
  method: string
  url: string
  headers?: Record<string, string>
  body?: string
  /** Follow 3xx redirects (default true). The final URL is returned regardless. */
  followRedirects?: boolean
}

export interface BridgeResponse {
  status: number
  /** Response headers, keys lowercased. Multi-valued headers are joined by ", ". */
  headers: Record<string, string>
  /** Every Set-Cookie header value, unmerged (they can't be joined safely). */
  setCookies: string[]
  body: string
  finalUrl: string
}

export interface HttpBridge {
  request(req: BridgeRequest): Promise<BridgeResponse>
}

// -- cookie jar -------------------------------------------------------------

/** A minimal cookie store: name → value, mirroring httpx's per-client jar. */
export class CookieJar {
  private jar = new Map<string, string>()

  /** Absorb Set-Cookie header values from a response. */
  ingest(setCookies: string[]): void {
    for (const sc of setCookies) {
      const pair = sc.split(";", 1)[0]
      const eq = pair.indexOf("=")
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      if (name) this.jar.set(name, value)
    }
  }

  get(name: string): string | undefined {
    return this.jar.get(name)
  }

  /** The Cookie request header for the current jar, or undefined if empty. */
  header(): string | undefined {
    if (this.jar.size === 0) return undefined
    return [...this.jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ")
  }

  clear(): void {
    this.jar.clear()
  }
}

// -- concurrency ------------------------------------------------------------

/** A counting semaphore, the async analogue of asyncio.Semaphore. */
export class Semaphore {
  private permits: number
  private waiters: Array<() => void> = []

  constructor(permits: number) {
    this.permits = permits
  }

  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
  }

  release(): void {
    const next = this.waiters.shift()
    if (next) next()
    else this.permits++
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire()
    try {
      return await fn()
    } finally {
      this.release()
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
