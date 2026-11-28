/**
 * F13 (security batch 2026-11-27): CSP connect-src without blanket https:/wss:.
 * Edge-safe (no Node imports).
 */
export const CSP_CONNECT_BASE = ["'self'", "http://127.0.0.1:*", "http://localhost:*", "ws://127.0.0.1:*", "ws://localhost:*", "https://basemaps.cartocdn.com", "https://*.basemaps.cartocdn.com"]
const CSP_ORIGIN_RE = /^(?:https|wss):\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?$/

export function cspConnectSources(extra = process.env.HUB_CSP_CONNECT_EXTRA ?? ""): string[] {
  const add = extra
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => CSP_ORIGIN_RE.test(x))
  return [...new Set([...CSP_CONNECT_BASE, ...add])]
}

