/**
 * osec3 — VPN probe honesty: "connected" only on an explicit CLI positive signal;
 * missing binaries → not_installed; unparseable/permission errors → unknown; an
 * interface existing is never proof; the exit IP is never returned.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { parseProtonStatus, parseWgInterfaces, probeVpn, type Runner } from "@/lib/privacy/vpn-probe"

const enoent = () => Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" })
const emptyNet = () => fs.mkdtempSync(path.join(os.tmpdir(), "net-empty-"))

function runner(map: Record<string, () => string>): Runner {
  return async (bin) => {
    const f = map[bin]
    if (!f) throw enoent()
    return f()
  }
}

const V2_CONNECTED = "Status:       Connected\nTime:         0:03:12\nIP:           203.0.113.77\nServer:       CH#12\nCountry:      Switzerland\nProtocol:     UDP\nKill Switch:  Enabled\n"
const V2_DISCONNECTED = "Status:       Disconnected\nKill Switch:  Disabled\n"
const V3_CONNECTED = "Proton VPN Connection Status\n---------------------------\nIP: \t\t 203.0.113.77\nServer: \t NL#41\nCountry: \t Netherlands\nProtocol: \t WIREGUARD\nKill switch: \t On\n"
const V3_NONE = "No active Proton VPN connection.\n"

describe("parseProtonStatus", () => {
  it("v2 connected → connected with server/country/kill-switch", () => {
    const p = parseProtonStatus(V2_CONNECTED)
    expect(p).toMatchObject({ state: "connected", server: "CH#12", country: "Switzerland", killSwitch: "Enabled" })
  })
  it("'Disconnected' is NEVER read as connected", () => {
    expect(parseProtonStatus(V2_DISCONNECTED).state).toBe("disconnected")
  })
  it("v3 header + server → connected", () => {
    expect(parseProtonStatus(V3_CONNECTED)).toMatchObject({ state: "connected", server: "NL#41", country: "Netherlands" })
  })
  it("v3 'No active Proton VPN connection' → disconnected", () => {
    expect(parseProtonStatus(V3_NONE).state).toBe("disconnected")
  })
  it("header without a Server line, or garbage → unknown (not assumed connected)", () => {
    expect(parseProtonStatus("Proton VPN Connection Status\n----\n").state).toBe("unknown")
    expect(parseProtonStatus("segfault").state).toBe("unknown")
    expect(parseProtonStatus("").state).toBe("unknown")
  })
  it("never returns the exit IP", () => {
    expect(JSON.stringify(parseProtonStatus(V2_CONNECTED))).not.toContain("203.0.113.77")
    expect(JSON.stringify(parseProtonStatus(V3_CONNECTED))).not.toContain("203.0.113.77")
  })
})

describe("parseWgInterfaces", () => {
  it("splits names and drops junk", () => {
    expect(parseWgInterfaces("wg0 proton0\n")).toEqual(["wg0", "proton0"])
    expect(parseWgInterfaces("\n")).toEqual([])
    expect(parseWgInterfaces("wg0 $(rm -rf /)")).toEqual(["wg0"])
  })
})

describe("probeVpn", () => {
  it("no binaries → not_installed", async () => {
    const r = await probeVpn({ run: runner({}), netDir: emptyNet() })
    expect(r.state).toBe("not_installed")
    expect(r.binary).toBeNull()
  })
  it("tunnel interface alone is NOT proof of connection", async () => {
    const net = emptyNet()
    fs.mkdirSync(path.join(net, "proton0"))
    fs.mkdirSync(path.join(net, "eth0"))
    const r = await probeVpn({ run: runner({}), netDir: net })
    expect(r.state).toBe("not_installed")
    expect(r.tunnelInterfaces).toEqual(["proton0"])
    expect(r.detail).toMatch(/not proof/)
  })
  it("Proton CLI connected → connected via proton-cli, IP not leaked", async () => {
    const r = await probeVpn({ run: runner({ "protonvpn-cli": () => V2_CONNECTED }), netDir: emptyNet() })
    expect(r).toMatchObject({ state: "connected", source: "proton-cli", binary: "protonvpn-cli", server: "CH#12" })
    expect(JSON.stringify(r)).not.toContain("203.0.113.77")
  })
  it("falls through to the v3 'protonvpn' binary name", async () => {
    const r = await probeVpn({ run: runner({ protonvpn: () => V3_NONE }), netDir: emptyNet() })
    expect(r).toMatchObject({ state: "disconnected", binary: "protonvpn" })
  })
  it("unrecognised Proton output + no wg → unknown, never connected", async () => {
    const r = await probeVpn({ run: runner({ "protonvpn-cli": () => "???" }), netDir: emptyNet() })
    expect(r.state).toBe("unknown")
  })
  it("Proton CLI error (not ENOENT) → unknown", async () => {
    const run: Runner = async (bin) => {
      if (bin === "protonvpn-cli") throw Object.assign(new Error("exit 1"), { code: 1 })
      throw enoent()
    }
    expect((await probeVpn({ run, netDir: emptyNet() })).state).toBe("unknown")
  })
  it("WireGuard interfaces up → connected via wireguard", async () => {
    const r = await probeVpn({ run: runner({ wg: () => "wg0\n" }), netDir: emptyNet() })
    expect(r).toMatchObject({ state: "connected", source: "wireguard" })
  })
  it("WireGuard no interfaces → disconnected", async () => {
    expect((await probeVpn({ run: runner({ wg: () => "\n" }), netDir: emptyNet() })).state).toBe("disconnected")
  })
  it("wg permission error → unknown", async () => {
    const run: Runner = async (bin) => {
      if (bin === "wg") throw Object.assign(new Error("Operation not permitted"), { code: 1 })
      throw enoent()
    }
    const r = await probeVpn({ run, netDir: emptyNet() })
    expect(r.state).toBe("unknown")
    expect(r.detail).toMatch(/CAP_NET_ADMIN/)
  })
})
