/**
 * VPN tunnel probe — REAL, read-only evidence that an operator-run VPN is up.
 *
 * Sources (fixed argv, no client input, short timeouts):
 *   1. Proton VPN CLI  `protonvpn-cli status` | `protonvpn status` | `proton-vpn-cli status`
 *   2. WireGuard       `wg show interfaces`   (needs CAP_NET_ADMIN; permission error → unknown)
 *   3. sysfs scan      /sys/class/net/{proton*,pvpn*,wg*,tun*}  — INFORMATIONAL ONLY
 *
 * Honesty rules (never simulate a connected VPN):
 *   - "connected" is reported ONLY on an explicit positive signal from a CLI.
 *   - A tunnel interface merely existing is NOT treated as connected.
 *   - Missing binaries → "not_installed"; errors / unparseable output → "unknown".
 *   - The VPN exit IP is never extracted or returned.
 *
 * Account login (e.g. the operator's Proton account) happens out-of-band in the
 * Proton CLI/app. The hub stores no VPN credentials. No secrets in git.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "fs"
import { execFile } from "child_process"

export type VpnState = "connected" | "disconnected" | "not_installed" | "unknown"

export interface VpnProbe {
  state: VpnState
  /** Which evidence source decided the state. */
  source: "proton-cli" | "wireguard" | "none"
  /** Binary actually used, if any. */
  binary: string | null
  detail: string
  server?: string
  country?: string
  killSwitch?: string
  /** Tunnel-looking interfaces seen in sysfs. Informational; never proof of connection. */
  tunnelInterfaces: string[]
  checkedAt: string
}

export interface ParsedProton {
  state: "connected" | "disconnected" | "unknown"
  server?: string
  country?: string
  killSwitch?: string
}

/** Runner signature (injectable for tests). Resolves stdout; rejects with an Error carrying `code`. */
export type Runner = (bin: string, args: string[]) => Promise<string>

export const PROTON_BINS = ["protonvpn-cli", "protonvpn", "proton-vpn-cli"] as const
const TUNNEL_IF = /^(proton|pvpn|wg|tun)[a-z0-9_.-]*$/i

function field(lines: string[], name: string): string | undefined {
  const re = new RegExp(`^\\s*${name}\\s*:\\s*(.+?)\\s*$`, "i")
  for (const l of lines) {
    const m = l.match(re)
    if (m) return m[1].slice(0, 80)
  }
  return undefined
}

/**
 * Parse Proton VPN CLI `status` output (community v2 and official linux-cli v3 formats).
 * Conservative: only an explicit positive signal yields "connected".
 */
export function parseProtonStatus(stdout: string): ParsedProton {
  const text = String(stdout || "")
  const lines = text.split(/\r?\n/)
  // Negative signals first — "Disconnected" contains "connected", so never substring-match.
  if (/no active proton ?vpn connection/i.test(text)) return { state: "disconnected" }
  const status = field(lines, "status")
  if (status && /^disconnected\b/i.test(status)) return { state: "disconnected" }

  const server = field(lines, "server")
  const country = field(lines, "country")
  const killSwitch = field(lines, "kill ?switch")
  const positiveV2 = Boolean(status && /^connected\b/i.test(status))
  // v3 prints a "Proton VPN Connection Status" header + a Server line only while connected.
  const positiveV3 = /proton ?vpn connection status/i.test(text) && Boolean(server)
  if (positiveV2 || positiveV3) return { state: "connected", server, country, killSwitch }
  return { state: "unknown" }
}

/** Parse `wg show interfaces` (whitespace-separated interface names). */
export function parseWgInterfaces(stdout: string): string[] {
  return String(stdout || "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,31}$/.test(s))
}

export function scanTunnelInterfaces(netDir = "/sys/class/net"): string[] {
  try {
    return fs.readdirSync(netDir).filter((n) => TUNNEL_IF.test(n)).slice(0, 16)
  } catch {
    return []
  }
}

function isNotFound(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code
  return code === "ENOENT"
}

export const defaultRunner: Runner = (bin, args) =>
  new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 4000, maxBuffer: 64 * 1024, env: { ...process.env, LC_ALL: "C" } }, (err, stdout) => {
      if (err) reject(err)
      else resolve(String(stdout))
    })
  })

/**
 * Probe for a live VPN tunnel. Never throws. Never reports "connected" without CLI evidence.
 */
export async function probeVpn(opts: { run?: Runner; netDir?: string } = {}): Promise<VpnProbe> {
  const run = opts.run ?? defaultRunner
  const tunnelInterfaces = scanTunnelInterfaces(opts.netDir)
  const checkedAt = new Date().toISOString()
  let sawAnyBinary = false
  let lastUnknown: { binary: string; detail: string; source: VpnProbe["source"] } | null = null

  for (const bin of PROTON_BINS) {
    try {
      const out = await run(bin, ["status"])
      sawAnyBinary = true
      const p = parseProtonStatus(out)
      if (p.state === "connected" || p.state === "disconnected") {
        return {
          state: p.state,
          source: "proton-cli",
          binary: bin,
          detail: p.state === "connected" ? "Proton CLI reports an active connection" : "Proton CLI reports no active connection",
          server: p.server,
          country: p.country,
          killSwitch: p.killSwitch,
          tunnelInterfaces,
          checkedAt,
        }
      }
      lastUnknown = { binary: bin, detail: "Proton CLI output not recognised — refusing to assume connected", source: "proton-cli" }
    } catch (err) {
      if (isNotFound(err)) continue
      sawAnyBinary = true
      lastUnknown = { binary: bin, detail: `Proton CLI status failed: ${String((err as Error)?.message || err).slice(0, 120)}`, source: "proton-cli" }
    }
  }

  try {
    const out = await run("wg", ["show", "interfaces"])
    sawAnyBinary = true
    const ifs = parseWgInterfaces(out)
    if (ifs.length) {
      return {
        state: "connected",
        source: "wireguard",
        binary: "wg",
        detail: `WireGuard interface(s) up: ${ifs.join(", ")}`,
        tunnelInterfaces,
        checkedAt,
      }
    }
    if (!lastUnknown) {
      return { state: "disconnected", source: "wireguard", binary: "wg", detail: "WireGuard reports no interfaces", tunnelInterfaces, checkedAt }
    }
  } catch (err) {
    if (!isNotFound(err)) {
      sawAnyBinary = true
      lastUnknown ??= { binary: "wg", detail: `wg show failed (often needs CAP_NET_ADMIN): ${String((err as Error)?.message || err).slice(0, 120)}`, source: "wireguard" }
    }
  }

  if (lastUnknown) {
    return { state: "unknown", source: lastUnknown.source, binary: lastUnknown.binary, detail: lastUnknown.detail, tunnelInterfaces, checkedAt }
  }
  return {
    state: sawAnyBinary ? "unknown" : "not_installed",
    source: "none",
    binary: null,
    detail: tunnelInterfaces.length
      ? `No Proton/WireGuard CLI found. Tunnel-like interfaces present (${tunnelInterfaces.join(", ")}) but that is not proof of a connection.`
      : "No Proton VPN or WireGuard CLI found on this host.",
    tunnelInterfaces,
    checkedAt,
  }
}

let cache: { at: number; probe: VpnProbe } | null = null

/** Cached probe for the hot fetch path (default TTL 15s). */
export async function probeVpnCached(ttlMs = 15_000, opts: { run?: Runner; netDir?: string } = {}): Promise<VpnProbe> {
  const now = Date.now()
  if (cache && now - cache.at < ttlMs) return cache.probe
  const probe = await probeVpn(opts)
  cache = { at: now, probe }
  return probe
}

export function resetVpnProbeCache(): void {
  cache = null
}
