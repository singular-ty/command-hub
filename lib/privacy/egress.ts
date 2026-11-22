/**
 * Egress profiles for server-side fetches (Operator-owned stack only).
 * Modes: direct | vpn | tor | proxy-chain
 *
 * Operator must run WireGuard / Tor / upstream proxies themselves.
 * This module only honors proxy env for non-direct modes — no tunnel setup,
 * no offense, no unauthorized access tooling.
 *
 * Env (names only):
 *   S3V3N_EGRESS_MODE   = direct | vpn | tor | proxy-chain  (default: direct)
 *   S3V3N_HTTP_PROXY    = http(s)://host:port  (vpn / proxy-chain / optional Tor HTTP bridge)
 *   S3V3N_TOR_SOCKS     = socks5://127.0.0.1:9050  (default)
 *   S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK = 1  (LEGACY, LEAK-RISK — restore old fail-open behaviour)
 *
 * FAIL-CLOSED (osec3): when a non-direct mode is selected and the privacy route is
 * not verifiably available, privacyFetch THROWS EgressBlockedError instead of
 * silently sending the request direct (which would leak the operator's real IP).
 *   vpn         → needs S3V3N_HTTP_PROXY (http/s) OR a VERIFIED tunnel (lib/privacy/vpn-probe)
 *   tor         → needs S3V3N_HTTP_PROXY pointing at an HTTP→SOCKS bridge
 *   proxy-chain → needs S3V3N_HTTP_PROXY (http/s)
 */

import net from "net"
import { URL } from "url"
import { probeVpnCached, type VpnProbe } from "./vpn-probe"

export type EgressMode = "direct" | "vpn" | "tor" | "proxy-chain"

export type EgressConfig = {
  mode: EgressMode
  httpProxy: string | null
  torSocks: string
  /** True when mode != direct and a usable HTTP proxy URL is configured. */
  proxyActive: boolean
  /** Tor SOCKS URL configured (reachability checked separately). */
  torConfigured: boolean
  note: string
}

const DEFAULT_TOR_SOCKS = "socks5://127.0.0.1:9050"

function parseMode(raw: string | undefined): EgressMode {
  const m = (raw || "direct").trim().toLowerCase()
  if (m === "vpn" || m === "tor" || m === "proxy-chain" || m === "direct") return m
  return "direct"
}

export function getEgressConfig(): EgressConfig {
  const mode = parseMode(process.env.S3V3N_EGRESS_MODE)
  const httpProxy =
    typeof process.env.S3V3N_HTTP_PROXY === "string" && process.env.S3V3N_HTTP_PROXY.trim()
      ? process.env.S3V3N_HTTP_PROXY.trim()
      : null
  const torSocks =
    typeof process.env.S3V3N_TOR_SOCKS === "string" && process.env.S3V3N_TOR_SOCKS.trim()
      ? process.env.S3V3N_TOR_SOCKS.trim()
      : DEFAULT_TOR_SOCKS

  const needsProxy = mode === "vpn" || mode === "tor" || mode === "proxy-chain"
  // undici ProxyAgent needs HTTP(S) proxy URL. For Tor SOCKS, Operator should
  // point S3V3N_HTTP_PROXY at an HTTP→SOCKS bridge, or run torsocks externally.
  const proxyUrl =
    httpProxy && /^https?:\/\//i.test(httpProxy)
      ? httpProxy
      : null

  let note =
    mode === "direct"
      ? "Direct egress — no proxy agent applied."
      : "Operator-run WireGuard/Tor/proxy required. App honors S3V3N_HTTP_PROXY for server fetches when set to http(s)://."

  if (mode === "proxy-chain") {
    if (proxyUrl) {
      note =
        "proxy-chain READY — first-hop HTTP(S) proxy configured; further hops are Operator infra. App attaches one ProxyAgent only."
    } else if (httpProxy) {
      note =
        "proxy-chain SELECTED but S3V3N_HTTP_PROXY is not http(s):// — ProxyAgent idle (NOT READY)."
    } else {
      note =
        "proxy-chain SELECTED but S3V3N_HTTP_PROXY unset — NOT CONFIGURED / NOT READY."
    }
  }

  if (mode === "tor" && !proxyUrl) {
    note +=
      " Tor SOCKS is configured for reachability checks; native undici needs an HTTP proxy bridge for fetch (set S3V3N_HTTP_PROXY)."
  }

  return {
    mode,
    httpProxy,
    torSocks,
    proxyActive: needsProxy && Boolean(proxyUrl),
    torConfigured: Boolean(torSocks),
    note,
  }
}

/** Parse host:port from socks5://127.0.0.1:9050 (TCP reachability only — no Tor protocol probe). */
export function parseSocksHostPort(socksUrl: string): { host: string; port: number } | null {
  try {
    const normalized = socksUrl.includes("://") ? socksUrl : `socks5://${socksUrl}`
    const u = new URL(normalized)
    const port = u.port ? Number(u.port) : 9050
    if (!u.hostname || !Number.isFinite(port)) return null
    return { host: u.hostname, port }
  } catch {
    return null
  }
}

/**
 * Passive TCP connect check to Tor SOCKS port (default 9050).
 * Does not speak SOCKS/Tor protocol — only "is something listening".
 */
export function checkTorSocksReachable(
  socksUrl?: string,
  timeoutMs = 800,
): Promise<{ reachable: boolean; host: string; port: number; detail: string }> {
  const cfg = getEgressConfig()
  const parsed = parseSocksHostPort(socksUrl || cfg.torSocks)
  if (!parsed) {
    return Promise.resolve({
      reachable: false,
      host: "?",
      port: 0,
      detail: "invalid S3V3N_TOR_SOCKS",
    })
  }
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const done = (reachable: boolean, detail: string) => {
      if (settled) return
      settled = true
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
      resolve({ reachable, host: parsed.host, port: parsed.port, detail })
    }
    socket.setTimeout(timeoutMs)
    socket.once("connect", () => done(true, "tcp-open"))
    socket.once("timeout", () => done(false, "tcp-timeout"))
    socket.once("error", (err) => done(false, err.message.slice(0, 80)))
    socket.connect(parsed.port, parsed.host)
  })
}

export type EgressRoute = "direct" | "proxy" | "system-tunnel" | "blocked"

export interface EgressReadiness {
  mode: EgressMode
  ready: boolean
  route: EgressRoute
  reason: string
  /** True unless the LEGACY direct-fallback opt-out is set. */
  failClosed: boolean
  legacyDirectFallback: boolean
  vpn: VpnProbe | null
}

/** Thrown when a privacy egress route was requested but is not available. Never falls back to direct. */
export class EgressBlockedError extends Error {
  readonly code = "EGRESS_BLOCKED"
  readonly mode: EgressMode
  constructor(message: string, mode: EgressMode) {
    super(message)
    this.name = "EgressBlockedError"
    this.mode = mode
  }
}

export function allowsLegacyDirectFallback(): boolean {
  const v = (process.env.S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK || "").trim().toLowerCase()
  return v === "1" || v === "true"
}

/**
 * Pure readiness decision (unit-tested). `vpn` is only consulted for mode=vpn without a proxy.
 * A VPN counts ONLY when the probe state is exactly "connected".
 */
export function evaluateEgressReadiness(cfg: EgressConfig, vpn: VpnProbe | null): EgressReadiness {
  const legacy = allowsLegacyDirectFallback()
  const base = { mode: cfg.mode, failClosed: !legacy, legacyDirectFallback: legacy, vpn }
  if (cfg.mode === "direct") {
    return { ...base, ready: true, route: "direct", reason: "direct egress selected (no privacy route requested)" }
  }
  if (cfg.proxyActive) {
    return { ...base, ready: true, route: "proxy", reason: `${cfg.mode}: http(s) proxy configured — requests use ProxyAgent` }
  }
  if (cfg.mode === "vpn" && vpn?.state === "connected") {
    return {
      ...base,
      ready: true,
      route: "system-tunnel",
      reason: `vpn: verified tunnel via ${vpn.source}${vpn.server ? ` (${vpn.server})` : ""} — OS routes egress`,
    }
  }
  const why =
    cfg.mode === "vpn"
      ? `vpn selected but no verified tunnel (probe=${vpn?.state ?? "not_run"}) and S3V3N_HTTP_PROXY not http(s)`
      : cfg.mode === "tor"
        ? "tor selected but S3V3N_HTTP_PROXY (HTTP→SOCKS bridge) not configured"
        : "proxy-chain selected but S3V3N_HTTP_PROXY not configured as http(s)://"
  return {
    ...base,
    ready: false,
    route: "blocked",
    reason: legacy ? `${why} — LEGACY fallback ON: requests go DIRECT (IP LEAK RISK)` : `${why} — FAIL-CLOSED: requests refused`,
  }
}

export async function getEgressReadiness(
  opts: { probe?: () => Promise<VpnProbe> } = {},
): Promise<EgressReadiness> {
  const cfg = getEgressConfig()
  const needsVpn = cfg.mode === "vpn" && !cfg.proxyActive
  const vpn = needsVpn ? await (opts.probe ?? (() => probeVpnCached()))() : null
  return evaluateEgressReadiness(cfg, vpn)
}

type UndiciLike = {
  ProxyAgent: new (opts: string | { uri: string }) => unknown
  fetch: (url: string | URL, opts?: Record<string, unknown>) => Promise<Response>
}

function loadUndiciDefault(): UndiciLike {
  // Dynamic require so edge/runtime without undici still builds
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("undici") as UndiciLike
}

/**
 * privacyFetch — direct mode uses global fetch. Non-direct modes FAIL CLOSED:
 * a blocked route or a failed proxied request throws EgressBlockedError and the
 * request is never re-sent direct (unless the LEGACY opt-out is set).
 */
export async function privacyFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  deps: { probe?: () => Promise<VpnProbe>; loadUndici?: () => UndiciLike } = {},
): Promise<Response> {
  const cfg = getEgressConfig()
  if (cfg.mode === "direct") return fetch(input, init)

  const readiness = await getEgressReadiness({ probe: deps.probe })
  if (readiness.route === "blocked") {
    if (readiness.legacyDirectFallback) return fetch(input, init)
    throw new EgressBlockedError(readiness.reason, cfg.mode)
  }
  if (readiness.route === "system-tunnel") return fetch(input, init)

  try {
    const undici = (deps.loadUndici ?? loadUndiciDefault)()
    const agent = new undici.ProxyAgent(cfg.httpProxy as string)
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url

    const headers = init?.headers
    const body = init?.body
    return (await undici.fetch(url, {
      method: init?.method || "GET",
      headers,
      body: body as string | Buffer | undefined,
      dispatcher: agent,
      signal: init?.signal as AbortSignal | undefined,
    })) as unknown as Response
  } catch (err) {
    if (readiness.legacyDirectFallback) return fetch(input, init)
    const msg = err instanceof Error ? err.message : String(err)
    throw new EgressBlockedError(
      `${cfg.mode}: proxied request failed (${msg.slice(0, 120)}) — refused direct fallback (fail-closed)`,
      cfg.mode,
    )
  }
}

/** True when URL is loopback / local seat (never route through egress proxy). */
export function isLocalSeatUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      u.hostname === "127.0.0.1" ||
      u.hostname === "localhost" ||
      u.hostname === "::1" ||
      u.hostname.endsWith(".local")
    )
  } catch {
    return false
  }
}

/**
 * Fetch helper that auto-skips proxy for local URLs.
 */
export async function egressAwareFetch(
  input: string,
  init?: RequestInit,
): Promise<Response> {
  if (isLocalSeatUrl(input)) return fetch(input, init)
  const cfg = getEgressConfig()
  if (cfg.mode === "direct") return fetch(input, init)
  return privacyFetch(input, init)
}
