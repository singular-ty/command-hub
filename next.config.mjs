import fs from "node:fs"
import { fileURLToPath } from "node:url"

// AURORA BLACK restructure: old routes -> new homes (301). Source of truth: config/aurora/route-map.json.
const AURORA_REDIRECTS = JSON.parse(fs.readFileSync(new URL("./config/aurora/route-map.json", import.meta.url), "utf8")).redirects

/** @type {import('next').NextConfig} */
const nextConfig = {
  // AURORA PORTABLE (docs/AURORA_PORTABLE.md): scripts/portable/build-portable.sh sets AURORA_PORTABLE=1 to emit a
  // self-contained .next/standalone server for the USB build. Docker / `next start` builds are unchanged.
  ...(process.env.AURORA_PORTABLE === "1"
    ? { output: "standalone", outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)) }
    : {}),
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  // Typecheck is enforced. Legacy modules that no route imports are listed in tsconfig "exclude" (see docs/MODULE_STATUS.md).
  typescript: { ignoreBuildErrors: false },
  images: { unoptimized: true },
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self'",
      "connect-src 'self' https: wss: http://127.0.0.1:* http://localhost:*",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      { key: "Content-Security-Policy", value: csp },
    ]
    // Permissions-Policy is set path-aware in middleware.ts only. Sending both
    // camera=() and camera=(self) on the same response would intersect to deny.
    const allowSensors = { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" }
    return [
      { source: "/:path*", headers: base },
      { source: "/companion", headers: [allowSensors] },
      { source: "/companion/:path*", headers: [allowSensors] },
      { source: "/device-bridge-mobile", headers: [allowSensors] },
      { source: "/device-bridge-mobile/:path*", headers: [allowSensors] },
      { source: "/intelligence/cctv", headers: [allowSensors] },
      { source: "/intel/cctv", headers: [allowSensors] },
      { source: "/ai/companion", headers: [allowSensors] },
      { source: "/ai/companion/:path*", headers: [allowSensors] },
      { source: "/intelligence/cctv/:path*", headers: [allowSensors] },
      { source: "/companion/sw.js", headers: [{ key: "Service-Worker-Allowed", value: "/companion/" }, { key: "Cache-Control", value: "no-cache" }] },
      { source: "/device-bridge-mobile/sw.js", headers: [{ key: "Service-Worker-Allowed", value: "/device-bridge-mobile/" }, { key: "Cache-Control", value: "no-cache" }] },
    ]
  },
  // The Device Bridge PWA moved from /companion/* to /device-bridge-mobile/* (/companion is now the Companion AI chat).
  // Paired phones and saved links use the old sub-paths, so those redirect (query strings such as ?session= are kept).
  async redirects() {
    return [
      ...AURORA_REDIRECTS,
      { source: "/companion/bridge", destination: "/device-bridge-mobile/bridge", permanent: false },
      { source: "/companion/hub-view", destination: "/device-bridge-mobile/hub-view", permanent: false },
      { source: "/companion/assistant", destination: "/device-bridge-mobile/assistant", permanent: false },
      { source: "/companion/devices", destination: "/device-bridge-mobile", permanent: false },
      { source: "/companion/manifest.webmanifest", destination: "/device-bridge-mobile/manifest.webmanifest", permanent: false },
    ]
  },
  transpilePackages: [
    "mapbox-gl",
    "@deck.gl/core",
    "@deck.gl/layers",
    "@deck.gl/aggregation-layers",
  ],
  webpack: (config) => {
    config.resolve.fallback = {
      ...(config.resolve.fallback || {}),
      fs: false,
      path: false,
      os: false,
      child_process: false,
      net: false,
      tls: false,
      bufferutil: false,
      "utf-8-validate": false,
    }
    return config
  },
}
export default nextConfig
