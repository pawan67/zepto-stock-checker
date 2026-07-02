import type { CapacitorConfig } from "@capacitor/cli"

const config: CapacitorConfig = {
  appId: "com.zeptofinder.app",
  appName: "Zepto Finder",
  webDir: "dist",
  android: {
    // The Zepto calls go through the native ZeptoHttp plugin (OkHttp), so the
    // WebView itself never needs cleartext or cross-origin access.
    allowMixedContent: false,
  },
}

export default config
