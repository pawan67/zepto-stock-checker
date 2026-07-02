// The native side of the HTTP bridge. `ZeptoHttp` is a small custom Capacitor
// plugin (see android/app/.../ZeptoHttpPlugin.kt) backed by OkHttp with NO
// cookie jar — cookies are owned in TS. This is what dodges browser CORS and,
// critically, lets us read Set-Cookie response headers the WebView can't.

import { registerPlugin } from "@capacitor/core"

import type { BridgeRequest, BridgeResponse, HttpBridge } from "./http-bridge"

interface NativeResponse {
  status: number
  headers: Record<string, string>
  setCookies: string[]
  body: string
  url: string
}

interface ZeptoHttpPlugin {
  request(options: {
    method: string
    url: string
    headers?: Record<string, string>
    body?: string
    followRedirects?: boolean
  }): Promise<NativeResponse>
}

const ZeptoHttp = registerPlugin<ZeptoHttpPlugin>("ZeptoHttp")

export class NativeHttpBridge implements HttpBridge {
  async request(req: BridgeRequest): Promise<BridgeResponse> {
    const res = await ZeptoHttp.request({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: req.body,
      followRedirects: req.followRedirects ?? true,
    })
    return {
      status: res.status,
      headers: res.headers ?? {},
      setCookies: res.setCookies ?? [],
      body: res.body ?? "",
      finalUrl: res.url ?? req.url,
    }
  }
}
