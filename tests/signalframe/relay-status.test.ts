import { describe, it, expect } from "vitest"
import { readFileSync } from "fs"
import path from "path"
import { deriveRelayTiles, toneFor, UI_ONLY_RELAY_LABELS, type RelayTile } from "@/lib/signalframe/relay-status"
import type { WhisperBridgeStatus } from "@/lib/signalframe/whisper-bridge-client"

const ALLOWED = ["ONLINE", "OFFLINE", "DEGRADED", "NOT CONFIGURED", "UNKNOWN"]
const byName = (tiles: RelayTile[], n: string) => tiles.find((t) => t.name === n)!

function bridge(over: Partial<WhisperBridgeStatus> = {}): WhisperBridgeStatus {
  return {
    channelConnected: false,
    sseConnected: false,
    lastEventAt: null,
    lastEventId: null,
    eventCount: 0,
    tabId: "t",
    transport: "none",
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    badge: "LOCAL MULTI-TAB",
    note: "",
    ...over,
  }
}

describe("ShadowRelay truth-only status", () => {
  it("every tile uses one of the five statuses and states a source", () => {
    for (const privacy of [
      { state: "idle" as const },
      { state: "ok" as const, egress: { mode: "direct", torReachable: false } },
      { state: "network-error" as const },
    ]) {
      for (const t of deriveRelayTiles({ privacy, bridge: null })) {
        expect(ALLOWED).toContain(t.status)
        expect(t.source.length).toBeGreaterThan(0)
      }
    }
  })

  it("unsupported labels are NOT CONFIGURED / UI ONLY with a neutral indicator — never ONLINE/WARNING", () => {
    const tiles = deriveRelayTiles({
      privacy: { state: "ok", egress: { mode: "proxy-chain", proxyActive: true, torReachable: true } },
      bridge: bridge({ channelConnected: true, sseConnected: true }),
    })
    for (const n of UI_ONLY_RELAY_LABELS) {
      const t = byName(tiles, n)
      expect(t.status).toBe("NOT CONFIGURED")
      expect(t.uiOnly).toBe(true)
      expect(t.source).toBe("none (UI only)")
      expect(toneFor(t.status)).toBe("neutral")
    }
  })

  it("offline/failed privacy endpoint shows UNKNOWN (not success) for egress tiles", () => {
    for (const privacy of [
      { state: "network-error" as const },
      { state: "http-error" as const, status: 500, error: "boom" },
      { state: "idle" as const },
    ]) {
      const tiles = deriveRelayTiles({ privacy, bridge: null })
      for (const n of ["VPN", "Tor", "ProxyChain"]) expect(byName(tiles, n).status).toBe("UNKNOWN")
      expect(tiles.some((t) => t.status === "ONLINE")).toBe(false)
    }
  })

  it("Localhop reflects whether the local health endpoint answered", () => {
    expect(byName(deriveRelayTiles({ privacy: { state: "ok", egress: {} }, bridge: null }), "Localhop").status).toBe("ONLINE")
    expect(byName(deriveRelayTiles({ privacy: { state: "http-error", status: 500 }, bridge: null }), "Localhop").status).toBe("DEGRADED")
    expect(byName(deriveRelayTiles({ privacy: { state: "network-error" }, bridge: null }), "Localhop").status).toBe("OFFLINE")
  })

  it("Tor uses the server-side TCP check", () => {
    const on = deriveRelayTiles({ privacy: { state: "ok", egress: { torReachable: true } }, bridge: null })
    const off = deriveRelayTiles({ privacy: { state: "ok", egress: { torReachable: false } }, bridge: null })
    expect(byName(on, "Tor").status).toBe("ONLINE")
    expect(byName(off, "Tor").status).toBe("OFFLINE")
  })

  it("VPN is never ONLINE — mode is declared by env, the tunnel is not probed", () => {
    const vpn = deriveRelayTiles({ privacy: { state: "ok", egress: { mode: "vpn" } }, bridge: null })
    expect(byName(vpn, "VPN").status).toBe("UNKNOWN")
    const direct = deriveRelayTiles({ privacy: { state: "ok", egress: { mode: "direct" } }, bridge: null })
    expect(byName(direct, "VPN").status).toBe("NOT CONFIGURED")
  })

  it("ProxyChain selected-but-unconfigured is DEGRADED; absent is NOT CONFIGURED", () => {
    expect(byName(deriveRelayTiles({ privacy: { state: "ok", egress: { mode: "proxy-chain" } }, bridge: null }), "ProxyChain").status).toBe("DEGRADED")
    expect(byName(deriveRelayTiles({ privacy: { state: "ok", egress: { mode: "direct" } }, bridge: null }), "ProxyChain").status).toBe("NOT CONFIGURED")
  })

  it("WhisperMesh tile comes from bridge presence", () => {
    expect(byName(deriveRelayTiles({ privacy: { state: "idle" }, bridge: null }), "WhisperMesh").status).toBe("UNKNOWN")
    expect(byName(deriveRelayTiles({ privacy: { state: "idle" }, bridge: bridge() }), "WhisperMesh").status).toBe("OFFLINE")
    expect(byName(deriveRelayTiles({ privacy: { state: "idle" }, bridge: bridge({ channelConnected: true }) }), "WhisperMesh").status).toBe("DEGRADED")
    expect(
      byName(deriveRelayTiles({ privacy: { state: "idle" }, bridge: bridge({ channelConnected: true, sseConnected: true }) }), "WhisperMesh").status,
    ).toBe("ONLINE")
  })

  it("component no longer contains MOCK chrome or warning-mapped chrome labels", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/signalframe/shadow-relay.tsx"), "utf8")
    expect(src).not.toMatch(/MOCK CHROME/)
    expect(src).not.toMatch(/RELAY_CHROME_LABELS/)
    expect(src).not.toMatch(/return "warning"/)
  })
})
