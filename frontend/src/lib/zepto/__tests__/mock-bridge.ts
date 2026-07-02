// The test analogue of httpx.MockTransport: a stateless HTTP bridge driven by a
// handler function. Lets the ZeptoClient / search engine be tested with zero
// network, exactly like the Python suite.

import type { BridgeRequest, BridgeResponse, HttpBridge } from "../http-bridge"

export interface MockResponse {
  status: number
  headers?: Record<string, string>
  setCookies?: string[]
  body?: string
  finalUrl?: string
}

export type Handler = (req: BridgeRequest, path: string) => MockResponse

export class MockHttpBridge implements HttpBridge {
  calls: BridgeRequest[] = []
  private handler: Handler

  constructor(handler: Handler) {
    this.handler = handler
  }

  async request(req: BridgeRequest): Promise<BridgeResponse> {
    this.calls.push(req)
    const path = new URL(req.url).pathname
    const r = this.handler(req, path)
    return {
      status: r.status,
      headers: r.headers ?? {},
      setCookies: r.setCookies ?? [],
      body: r.body ?? "",
      finalUrl: r.finalUrl ?? req.url,
    }
  }

  methods(): string[] {
    return this.calls.map((c) => c.method)
  }
}

export const SESSION_COOKIE = "session_id=abc; Path=/; HttpOnly"
