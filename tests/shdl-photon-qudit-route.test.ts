/**
 * /api/shdl/photon-qudit route tests — auth fail-closed, codec round-trips, verify fail-closed, spectral fixture
 * labelling, sigil round-trip, SIMULATED channel, simulator physics (Bell-type correlation, seeded reproducibility).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { NextRequest } from "next/server"
import * as route from "@/app/api/shdl/photon-qudit/route"

const TOKEN = "photon-qudit-test-token-5f1e"
const saved: Record<string, string | undefined> = {}
type J = Record<string, any>

function req(body?: unknown, token: string | null = TOKEN) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (token !== null) headers.Authorization = `Bearer ${token}`
  return new NextRequest(new URL("/api/shdl/photon-qudit", "http://localhost:3000"), { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) })
}
async function post(body: unknown): Promise<{ status: number; j: J }> {
  const r = await route.POST(req(body))
  return { status: r.status, j: (await r.json()) as J }
}
const obsOf = (syms: J[]) => syms.map(({ lambdaNm, phaseDeg, slot, amplitude }) => ({ lambdaNm, phaseDeg, slot, amplitude }))

beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "HUB_OPEN_LAB", "SECURE_MODE", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY"]) saved[k] = process.env[k]
  process.env.HUB_API_TOKEN = TOKEN
  delete process.env.HUB_OPEN_LAB
  delete process.env.SECURE_MODE
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

describe("auth", () => {
  it("fails closed without or with a wrong token", async () => {
    expect((await route.GET(req(undefined, null))).status).toBeGreaterThanOrEqual(401)
    expect((await route.POST(req({ action: "encode", text: "x" }, "wrong"))).status).toBeGreaterThanOrEqual(401)
  })
})

describe("GET describe", () => {
  it("returns rails, phases, 16-symbol alphabet and honest maturity labels with the SHDL invariant", async () => {
    const r = await route.GET(req())
    const j = (await r.json()) as J
    expect(r.status).toBe(200)
    expect(j.rails.map((x: J) => x.nominalNm)).toEqual([405, 520, 630, 850])
    expect(j.phasesDeg).toEqual([0, 90, 180, 270])
    expect(j.alphabet.d).toBe(16)
    expect(j.labels).toMatchObject({ software: "BUILT+TESTED", hardware: "DESIGNED", mechanism: "UNVERIFIED" })
    expect(j.crossLockPwmHz).toBe(108)
    expect(j.pwmCyclesPerSymbol).toBe(3)
    expect(j.lattice_sync).toBe(false)
    expect(j.hold).toBe("HOLD_VYRNA_UNSYNC")
  })
})

describe("encode / decode / verify", () => {
  it("round-trips UTF-8 text through the 16-symbol alphabet", async () => {
    const e = await post({ action: "encode", text: "AXIOS ⟁" })
    expect(e.status).toBe(200)
    expect(e.j.symbolCount).toBe(e.j.bytes * 2)
    const d = await post({ action: "verify", observations: obsOf(e.j.symbols) })
    expect(d.status).toBe(200)
    expect(d.j.verified).toBe(true)
    expect(d.j.text).toBe("AXIOS ⟁")
  })
  it("decode reports a drifted symbol; verify refuses it (fail closed)", async () => {
    const e = await post({ action: "encode", text: "hi" })
    const obs = obsOf(e.j.symbols)
    obs[1] = { ...obs[1], lambdaNm: obs[1].lambdaNm + 0.5 } // outside ±0.2 nm
    const d = await post({ action: "decode", observations: obs })
    expect(d.status).toBe(200)
    expect(d.j.verified).toBe(false)
    expect(d.j.verifiedCount).toBe(obs.length - 1)
    expect(d.j.results[1].checks.lambda).toBe(false)
    const v = await post({ action: "verify", observations: obs })
    expect(v.status).toBe(422)
    expect(v.j.ok).toBe(false)
  })
  it("supports other phase counts and rejects bad input with 400", async () => {
    const e = await post({ action: "encode", bytesHex: "00ff7f", phases: 8 })
    expect(e.j.d).toBe(32)
    const d = await post({ action: "verify", observations: obsOf(e.j.symbols), phases: 8 })
    expect(d.j.bytesHex).toBe("00ff7f")
    expect((await post({ action: "encode" })).status).toBe(400)
    expect((await post({ action: "encode", bytesHex: "zz" })).status).toBe(400)
    expect((await post({ action: "nope" })).status).toBe(400)
    expect((await post({ action: "decode", observations: [{ lambdaNm: "x", phaseDeg: 0 }] })).status).toBe(400)
  })
})

describe("spectral check", () => {
  it("accepts within ±0.2 nm, flags drift outside, and the C³-L message is always fixture:true", async () => {
    const a = await post({ action: "spectral", rail: "L2", observedNm: 520.1 })
    expect(a.j.check.status).toBe("accepted")
    expect(a.j.source).toBe("fixture")
    expect(a.j.message.fixture).toBe(true)
    const b = await post({ action: "spectral", rail: "L3", observedNm: 630.35 })
    expect(b.j.check.status).toBe("drift")
    expect(b.j.message.type).toBe("shdl.drift.detected")
    expect(b.j.message.fixture).toBe(true)
    expect((await post({ action: "spectral", rail: "L9", observedNm: 1 })).status).toBe(400)
  })
})

describe("sigil convert", () => {
  it("glyph vector → gate symbols → glyph, and refuses to invent a vector", async () => {
    const vector = Array.from({ length: 16 }, (_, i) => Math.cos(i + 0.5))
    const e = await post({ action: "sigil_encode", label: "pqg-route", vector })
    expect(e.status).toBe(200)
    expect(e.j.symbolCount).toBe(e.j.packetBytes * 2)
    const d = await post({ action: "sigil_decode", observations: obsOf(e.j.symbols) })
    expect(d.status).toBe(200)
    expect(d.j.glyph.label).toBe("pqg-route")
    expect(d.j.tone).toEqual(e.j.tone)
    expect((await post({ action: "sigil_encode", label: "x" })).status).toBe(400)
  })
})

describe("channel (SIMULATED)", () => {
  it("is labelled SIMULATED, seeded-reproducible, and noisier channels have higher SER", async () => {
    const lo = await post({ action: "channel", sigmaNm: 0.02, sigmaPhaseDeg: 2, trials: 3000, seed: 7 })
    const lo2 = await post({ action: "channel", sigmaNm: 0.02, sigmaPhaseDeg: 2, trials: 3000, seed: 7 })
    const hi = await post({ action: "channel", sigmaNm: 0.3, sigmaPhaseDeg: 40, trials: 3000, seed: 7 })
    expect(lo.j.label).toBe("SIMULATED")
    expect(lo.j.ser).toEqual(lo2.j.ser)
    expect(hi.j.ser.ser).toBeGreaterThan(lo.j.ser.ser)
  })
})

describe("simulator", () => {
  it("F then CSUM on two d=4 qudits gives the maximally entangled state (uniform on |j,j⟩)", async () => {
    const s = await post({ action: "simulate", d: 4, n: 2, ops: [{ gate: "F", q: 0 }, { gate: "CSUM", q: 0, q2: 1 }], shots: 4000, seed: 3 })
    expect(s.status).toBe(200)
    expect(s.j.nonzero).toHaveLength(4)
    for (const b of s.j.nonzero) {
      expect(b.digits[0]).toBe(b.digits[1])
      expect(b.p).toBeCloseTo(0.25, 10)
    }
    expect(s.j.norm).toBeCloseTo(1, 12)
    // every sampled outcome is perfectly correlated
    for (const c of s.j.counts) expect(c.digits[0]).toBe(c.digits[1])
    expect(s.j.counts.reduce((a: number, c: J) => a + c.count, 0)).toBe(4000)
    expect(s.j.label).toMatch(/CLASSICAL SIMULATION/)
  })
  it("X^d = I, F·F† = I, measurement collapses, and seeded runs reproduce", async () => {
    const x = await post({ action: "simulate", d: 5, n: 1, init: [2], ops: [{ gate: "X", q: 0, power: 5 }] })
    expect(x.j.nonzero).toEqual([expect.objectContaining({ digits: [2], p: expect.closeTo(1, 12) })])
    const f = await post({ action: "simulate", d: 6, n: 1, init: [4], ops: [{ gate: "F", q: 0 }, { gate: "Fdg", q: 0 }] })
    expect(f.j.nonzero).toHaveLength(1)
    expect(f.j.nonzero[0].digits).toEqual([4])
    const m1 = await post({ action: "simulate", d: 4, n: 2, ops: [{ gate: "F", q: 0 }, { gate: "CSUM", q: 0, q2: 1 }, { gate: "MEASURE", q: 0 }], seed: 99 })
    const m2 = await post({ action: "simulate", d: 4, n: 2, ops: [{ gate: "F", q: 0 }, { gate: "CSUM", q: 0, q2: 1 }, { gate: "MEASURE", q: 0 }], seed: 99 })
    expect(m1.j.measurements).toEqual(m2.j.measurements)
    expect(m1.j.nonzero).toHaveLength(1)
    const k = m1.j.measurements[0].outcome
    expect(m1.j.nonzero[0].digits).toEqual([k, k])
  })
  it("rejects oversize registers and bad ops", async () => {
    expect((await post({ action: "simulate", d: 64, n: 3 })).status).toBe(400)
    expect((await post({ action: "simulate", d: 4, n: 2, ops: [{ gate: "CSUM", q: 0, q2: 0 }] })).status).toBe(400)
    expect((await post({ action: "simulate", d: 4, n: 1, ops: [{ gate: "PHASE", q: 0, phasesDeg: [0, 90] }] })).status).toBe(400)
    expect((await post({ action: "simulate", d: 4, n: 1, ops: [{ gate: "H", q: 0 }] })).status).toBe(400)
  })
})
