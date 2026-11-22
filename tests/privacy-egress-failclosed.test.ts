/**
 * osec3 — privacy egress FAIL-CLOSED. Before this change privacyFetch silently
 * re-sent requests DIRECT when the privacy route was missing or the proxy failed
 * (real-IP leak). Now every non-direct failure throws EgressBlockedError and the
 * global fetch is never called, unless the LEGACY opt-out is explicitly set.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  EgressBlockedError,
  evaluateEgressReadiness,
  egressAwareFetch,
  getEgressConfig,
  privacyFetch,
} from "@/lib/privacy/egress"
import type { VpnProbe } from "@/lib/privacy/vpn-probe"

const KEYS = ["S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY", "S3V3N_TOR_SOCKS", "S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK"] as const
const saved: Record<string, string | undefined> = {}

function vpn(state: VpnProbe["state"]): VpnProbe {
  return { state, source: state === "connected" ? "proton-cli" : "none", binary: null, detail: "", tunnelInterfaces: [], checkedAt: "" }
}
function env(mode: string, proxy?: string, legacy?: boolean) {
  process.env.S3V3N_EGRESS_MODE = mode
  if (proxy) process.env.S3V3N_HTTP_PROXY = proxy
  else delete process.env.S3V3N_HTTP_PROXY
  if (legacy) process.env.S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK = "1"
  else delete process.env.S3V3N_EGRESS_ALLOW_DIRECT_FALLBACK
}

let directFetch: ReturnType<typeof vi.fn>
beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k]
  directFetch = vi.fn(async () => new Response("direct", { status: 200 }))
  vi.stubGlobal("fetch", directFetch)
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]))
})

describe("evaluateEgressReadiness", () => {
  it("direct is ready without any probe", () => {
    env("direct")
    expect(evaluateEgressReadiness(getEgressConfig(), null)).toMatchObject({ ready: true, route: "direct", failClosed: true })
  })
  it("proxy-chain / tor without an http(s) proxy are BLOCKED", () => {
    env("proxy-chain")
    expect(evaluateEgressReadiness(getEgressConfig(), null)).toMatchObject({ ready: false, route: "blocked" })
    env("proxy-chain", "socks5://127.0.0.1:1080")
    expect(evaluateEgressReadiness(getEgressConfig(), null).route).toBe("blocked")
    env("tor")
    expect(evaluateEgressReadiness(getEgressConfig(), null).reason).toMatch(/FAIL-CLOSED/)
  })
  it("vpn is ready ONLY with a CLI-verified tunnel or an http(s) proxy", () => {
    env("vpn")
    expect(evaluateEgressReadiness(getEgressConfig(), vpn("connected")).route).toBe("system-tunnel")
    for (const s of ["disconnected", "unknown", "not_installed"] as const) {
      expect(evaluateEgressReadiness(getEgressConfig(), vpn(s)).route).toBe("blocked")
    }
    expect(evaluateEgressReadiness(getEgressConfig(), null).route).toBe("blocked")
    env("vpn", "http://127.0.0.1:8118")
    expect(evaluateEgressReadiness(getEgressConfig(), vpn("not_installed")).route).toBe("proxy")
  })
  it("LEGACY opt-out is loudly flagged as an IP leak risk", () => {
    env("vpn", undefined, true)
    const r = evaluateEgressReadiness(getEgressConfig(), vpn("unknown"))
    expect(r).toMatchObject({ route: "blocked", failClosed: false, legacyDirectFallback: true })
    expect(r.reason).toMatch(/IP LEAK RISK/)
  })
})

describe("privacyFetch fail-closed", () => {
  it("direct mode uses global fetch", async () => {
    env("direct")
    await privacyFetch("https://example.com/")
    expect(directFetch).toHaveBeenCalledTimes(1)
  })
  it("vpn mode with no verified tunnel THROWS and never goes direct", async () => {
    env("vpn")
    await expect(privacyFetch("https://example.com/", undefined, { probe: async () => vpn("not_installed") })).rejects.toBeInstanceOf(EgressBlockedError)
    await expect(privacyFetch("https://example.com/", undefined, { probe: async () => vpn("unknown") })).rejects.toThrow(/FAIL-CLOSED/)
    expect(directFetch).not.toHaveBeenCalled()
  })
  it("vpn mode with a CLI-verified tunnel sends via the OS route", async () => {
    env("vpn")
    await privacyFetch("https://example.com/", undefined, { probe: async () => vpn("connected") })
    expect(directFetch).toHaveBeenCalledTimes(1)
  })
  it("proxy mode uses ProxyAgent, not global fetch", async () => {
    env("proxy-chain", "http://127.0.0.1:8118")
    const proxied = vi.fn(async () => new Response("proxied"))
    class ProxyAgent {
      constructor(public uri: unknown) {}
    }
    const res = await privacyFetch("https://example.com/x", undefined, { loadUndici: () => ({ ProxyAgent, fetch: proxied }) })
    expect(await res.text()).toBe("proxied")
    expect(proxied).toHaveBeenCalledTimes(1)
    const opts = (proxied.mock.calls[0] as unknown[])[1] as { dispatcher: { uri: unknown } }
    expect(opts.dispatcher.uri).toBe("http://127.0.0.1:8118")
    expect(directFetch).not.toHaveBeenCalled()
  })
  it("proxy down → EgressBlockedError, no direct retry", async () => {
    env("proxy-chain", "http://127.0.0.1:8118")
    const loadUndici = () => ({
      ProxyAgent: class {},
      fetch: async () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:8118")
      },
    })
    await expect(privacyFetch("https://example.com/", undefined, { loadUndici })).rejects.toThrow(/refused direct fallback/)
    expect(directFetch).not.toHaveBeenCalled()
  })
  it("undici unavailable → EgressBlockedError, no direct retry", async () => {
    env("tor", "http://127.0.0.1:8118")
    const loadUndici = () => {
      throw new Error("Cannot find module 'undici'")
    }
    await expect(privacyFetch("https://example.com/", undefined, { loadUndici })).rejects.toBeInstanceOf(EgressBlockedError)
    expect(directFetch).not.toHaveBeenCalled()
  })
  it("LEGACY opt-out restores the old direct fallback (explicit only)", async () => {
    env("vpn", undefined, true)
    await privacyFetch("https://example.com/", undefined, { probe: async () => vpn("unknown") })
    expect(directFetch).toHaveBeenCalledTimes(1)
  })
  it("egressAwareFetch: loopback seats bypass the gate; remote URLs are gated", async () => {
    env("proxy-chain")
    await egressAwareFetch("http://127.0.0.1:11434/api/tags")
    expect(directFetch).toHaveBeenCalledTimes(1)
    await expect(egressAwareFetch("https://api.venice.ai/api/v1/models")).rejects.toBeInstanceOf(EgressBlockedError)
    expect(directFetch).toHaveBeenCalledTimes(1)
  })
})
