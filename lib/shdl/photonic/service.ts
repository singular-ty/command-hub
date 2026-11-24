/**
 * SHDL · Photon-Qudit Gate — Command Hub service layer (used by /api/shdl/photon-qudit and /shdl/photon-qudit).
 *
 * Every number returned here is COMPUTED by lib/shdl/photonic in this request. Nothing is measured from optics:
 * channel output is labelled SIMULATED and every Spectral Check → C³-L message built here is fixture:true.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { DEFAULT_RAILS, SOURCE_TOL_NM } from "./lambda-rails"
import { SOURCE_PHASE_RATE_HZ, SOURCE_PHASE_STEPS_DEG, phaseSteps } from "./phase-state"
import { spectralCheck, toOpticalMessage } from "./spectral-check"
import {
  PHOTON_QUDIT_MATURITY, SOURCE_CROSS_LOCK_PWM_HZ, buildAlphabet, bytesToSymbols, decodeObservation, decodeSigilObservations,
  encodeSigilPacket, encodeSymbol, pwmCyclesPerSymbol, simulateChannel, simulateSER, symbolsToBytes, type Alphabet, type QState,
} from "./photon-qudit"
import { QUDIT_SIM_LABEL, QuditRegister, cAbs2, csum, cz, fourier, mulberry32, oamBasis, pauliX, pauliZ, phaseGate, secureUniform, type Matrix } from "./qudit"
import { buildPacket, encodePacket } from "../../sigil-channel/encoding/packet"
import { makeGlyph } from "../../sigil-channel/encoding/glyph"

export const PHOTON_QUDIT_LABELS = {
  software: "BUILT+TESTED",
  hardware: "DESIGNED",
  mechanism: "UNVERIFIED",
  simulation: QUDIT_SIM_LABEL,
  note: "Classical software simulation and symbol codec. No optical hardware exists yet; quantum behaviour is not claimed.",
} as const

export const LIMITS = { maxTextBytes: 4096, maxObservations: 65536, maxStateSize: 4096, maxOps: 256, maxShots: 100000, maxTrials: 200000, maxSigilVector: 1024 } as const

export class PqInputError extends Error {}
const bad = (m: string): never => {
  throw new PqInputError(m)
}
const num = (v: unknown, name: string): number => (typeof v === "number" && Number.isFinite(v) ? v : bad(`${name} must be a finite number`))
const int = (v: unknown, name: string, lo: number, hi: number): number => {
  const n = num(v, name)
  if (!Number.isInteger(n) || n < lo || n > hi) bad(`${name} must be an integer in ${lo}..${hi}`)
  return n
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
function fromHex(s: string): Uint8Array {
  const t = s.replace(/\s+/g, "")
  if (t.length % 2 || /[^0-9a-f]/i.test(t)) bad("bytesHex must be an even-length hex string")
  return Uint8Array.from(t.match(/../g) ?? [], (h) => parseInt(h, 16))
}
function utf8OrNull(b: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b)
  } catch {
    return null
  }
}

/** Default alphabet (4 rails × 4 phases = 16), or a phase-count override (2..16 evenly spaced phases). */
export function alphabetFrom(body: Record<string, unknown>): Alphabet {
  if (body.phases === undefined) return buildAlphabet()
  const p = int(body.phases, "phases", 2, 16)
  return buildAlphabet({ phasesDeg: phaseSteps(p), phaseTolDeg: Math.min(15, 360 / p / 2 - 0.5) })
}

export function describe() {
  const alpha = buildAlphabet()
  return {
    ok: true,
    labels: PHOTON_QUDIT_LABELS,
    maturity: PHOTON_QUDIT_MATURITY,
    rails: DEFAULT_RAILS,
    toleranceNm: SOURCE_TOL_NM,
    phasesDeg: [...SOURCE_PHASE_STEPS_DEG],
    phaseRateHz: SOURCE_PHASE_RATE_HZ,
    crossLockPwmHz: SOURCE_CROSS_LOCK_PWM_HZ,
    pwmCyclesPerSymbol: pwmCyclesPerSymbol(alpha),
    alphabet: { d: alpha.d, symbols: alpha.symbols, oam: oamBasis(4) },
    limits: LIMITS,
    actions: ["encode", "decode", "verify", "spectral", "sigil_encode", "sigil_decode", "channel", "simulate"],
  }
}

function parseObservations(v: unknown): QState[] {
  if (!Array.isArray(v) || v.length === 0) bad("observations must be a non-empty array")
  const arr = v as unknown[]
  if (arr.length > LIMITS.maxObservations) bad(`at most ${LIMITS.maxObservations} observations`)
  return arr.map((o, i) => {
    if (!o || typeof o !== "object") bad(`observation ${i} must be an object`)
    const r = o as Record<string, unknown>
    return { lambdaNm: num(r.lambdaNm, `observations[${i}].lambdaNm`), phaseDeg: num(r.phaseDeg, `observations[${i}].phaseDeg`), slot: r.slot === undefined ? 0 : num(r.slot, `observations[${i}].slot`), amplitude: r.amplitude === undefined ? 1 : num(r.amplitude, `observations[${i}].amplitude`) }
  })
}

export function encode(body: Record<string, unknown>) {
  const alpha = alphabetFrom(body)
  let bytes: Uint8Array
  if (typeof body.text === "string") bytes = new TextEncoder().encode(body.text)
  else if (typeof body.bytesHex === "string") bytes = fromHex(body.bytesHex)
  else if (Array.isArray(body.symbols)) {
    const ks = (body.symbols as unknown[]).map((k, i) => int(k, `symbols[${i}]`, 0, alpha.d - 1))
    return { ok: true, d: alpha.d, source: "symbols", symbols: ks.map((k) => encodeSymbol(alpha, k)) }
  } else return bad("provide text, bytesHex or symbols")
  if (bytes.length > LIMITS.maxTextBytes) bad(`input over ${LIMITS.maxTextBytes} bytes`)
  const ks = bytesToSymbols(bytes, alpha.d)
  return { ok: true, d: alpha.d, source: typeof body.text === "string" ? "text" : "bytesHex", bytes: bytes.length, bytesHex: hex(bytes), symbolCount: ks.length, durationS: ks.length / alpha.symbolRateHz, symbols: ks.map((k) => encodeSymbol(alpha, k)) }
}

/** decode: nearest state per symbol (reports unverified symbols). verify: same, but ok only when all verify. */
export function decode(body: Record<string, unknown>, strict: boolean) {
  const alpha = alphabetFrom(body)
  const obs = parseObservations(body.observations)
  const results = obs.map((o) => decodeObservation(alpha, o))
  const ks = results.map((r) => r.k)
  const verifiedCount = results.filter((r) => r.verified).length
  const allVerified = verifiedCount === results.length
  let bytesHex: string | null = null, text: string | null = null, bytesError: string | null = null
  try {
    const b = symbolsToBytes(ks, alpha.d)
    bytesHex = hex(b)
    text = utf8OrNull(b)
  } catch (e) {
    bytesError = (e as Error).message
  }
  return { ok: strict ? allVerified : true, verified: allVerified, verifiedCount, total: results.length, d: alpha.d, symbols: ks, results, bytesHex, text, bytesError }
}

export function spectral(body: Record<string, unknown>) {
  const railId = typeof body.rail === "string" ? body.rail : bad("rail id required (L1..L4)")
  const rail = DEFAULT_RAILS.find((r) => r.id === railId) ?? bad(`unknown rail ${railId}`)
  const check = spectralCheck(rail, num(body.observedNm, "observedNm"))
  const message = toOpticalMessage({ check, origin: "simulated", nodeId: "command-hub-ui", runId: `pq-${Date.now()}`, configSha256: "0".repeat(64), calibratedSpread: body.calibratedSpread === undefined || body.calibratedSpread === null ? null : num(body.calibratedSpread, "calibratedSpread"), samples: 1 })
  return { ok: true, source: "fixture", note: "Operator-entered wavelength, not a sensor reading. The C³-L message is fixture:true and the live engine rejects it.", check, message }
}

function vectorFrom(body: Record<string, unknown>): number[] {
  if (Array.isArray(body.vector)) {
    const v = (body.vector as unknown[]).map((x, i) => num(x, `vector[${i}]`))
    if (v.length < 2 || v.length > LIMITS.maxSigilVector) bad(`vector length must be 2..${LIMITS.maxSigilVector}`)
    if (v.every((x) => x === 0)) bad("vector must not be all zeros")
    return v
  }
  return bad("vector (array of numbers, e.g. an embedding) is required — no vector is invented server-side")
}

export function sigilEncode(body: Record<string, unknown>) {
  const alpha = alphabetFrom(body)
  const label = typeof body.label === "string" && body.label.trim() ? body.label : bad("label required")
  const glyph = makeGlyph({ label, source: "embed", provider: typeof body.provider === "string" ? body.provider : "operator", model: typeof body.model === "string" ? body.model : "operator-vector", vector: vectorFrom(body) })
  const packet = buildPacket(glyph)
  const wire = encodePacket(packet)
  const symbols = encodeSigilPacket(alpha, packet)
  return { ok: true, d: alpha.d, packetBytes: wire.length, packetHex: hex(wire), tone: packet.tone, cymatic: packet.cymatic, symbolCount: symbols.length, symbols }
}

export function sigilDecode(body: Record<string, unknown>) {
  const alpha = alphabetFrom(body)
  const obs = parseObservations(body.observations)
  const { packet, symbols } = decodeSigilObservations(alpha, obs)
  return { ok: true, d: alpha.d, symbols, glyph: { label: packet.glyph.label, provider: packet.glyph.provider, model: packet.glyph.model, dims: packet.glyph.vector.length }, tone: packet.tone, cymatic: packet.cymatic }
}

/** SIMULATED Gaussian channel: optional stream through the channel + SER estimate. */
export function channel(body: Record<string, unknown>) {
  const alpha = alphabetFrom(body)
  const noise = { sigmaNm: num(body.sigmaNm ?? 0.05, "sigmaNm"), sigmaPhaseDeg: num(body.sigmaPhaseDeg ?? 5, "sigmaPhaseDeg") }
  if (noise.sigmaNm < 0 || noise.sigmaPhaseDeg < 0) bad("noise must be ≥ 0")
  const trials = int(body.trials ?? 2000, "trials", 1, LIMITS.maxTrials)
  const seed = int(body.seed ?? 1, "seed", 0, 2 ** 31)
  const ser = simulateSER(alpha, noise, trials, seed)
  let stream = null
  if (Array.isArray(body.symbols)) {
    const sent = (body.symbols as unknown[]).slice(0, LIMITS.maxObservations).map((k, i) => encodeSymbol(alpha, int(k, `symbols[${i}]`, 0, alpha.d - 1)))
    stream = simulateChannel(alpha, sent, noise, mulberry32(seed + 1))
  }
  return { ok: true, label: "SIMULATED", noise, ser, observations: stream }
}

const GATES = ["X", "Z", "F", "Fdg", "PHASE", "CSUM", "CZ", "MEASURE"] as const
type Op = { gate: (typeof GATES)[number]; q: number; q2?: number; power?: number; phasesDeg?: number[] }

function pow(m: Matrix, n: number, apply: (u: Matrix) => void) {
  for (let i = 0; i < n; i++) apply(m)
}

/** Run a gate program on an n-qudit register. Seeded → reproducible; unseeded → CSPRNG measurement. */
export function simulate(body: Record<string, unknown>) {
  const d = int(body.d ?? 4, "d", 2, 64)
  const n = int(body.n ?? 1, "n", 1, 12)
  if (d ** n > LIMITS.maxStateSize) bad(`state size d^n = ${d ** n} exceeds ${LIMITS.maxStateSize}`)
  const init = body.init === undefined ? Array(n).fill(0) : Array.isArray(body.init) ? (body.init as unknown[]).map((x, i) => int(x, `init[${i}]`, 0, d - 1)) : bad("init must be an array of digits")
  if (init.length !== n) bad(`init must have ${n} digits`)
  const ops = Array.isArray(body.ops) ? (body.ops as unknown[]) : []
  if (ops.length > LIMITS.maxOps) bad(`at most ${LIMITS.maxOps} ops`)
  const seeded = body.seed !== undefined && body.seed !== null
  const rng = seeded ? mulberry32(int(body.seed, "seed", 0, 2 ** 31)) : secureUniform
  const reg = new QuditRegister(d, n, init)
  const measurements: Array<{ op: number; q: number; outcome: number }> = []
  ops.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") bad(`ops[${i}] must be an object`)
    const o = raw as Op
    if (!GATES.includes(o.gate)) bad(`ops[${i}].gate must be one of ${GATES.join(", ")}`)
    const q = int(o.q, `ops[${i}].q`, 0, n - 1)
    const p = o.power === undefined ? 1 : int(o.power, `ops[${i}].power`, 0, d)
    switch (o.gate) {
      case "X": return pow(pauliX(d), p, (u) => reg.apply1(u, q))
      case "Z": return pow(pauliZ(d), p, (u) => reg.apply1(u, q))
      case "F": return pow(fourier(d), p, (u) => reg.apply1(u, q))
      case "Fdg": return pow(fourier(d), p * 3, (u) => reg.apply1(u, q)) // F⁴ = I, so F† = F³
      case "PHASE": {
        const ph = Array.isArray(o.phasesDeg) ? o.phasesDeg.map((x, j) => num(x, `ops[${i}].phasesDeg[${j}]`)) : bad(`ops[${i}].phasesDeg required`)
        if (ph.length !== d) bad(`ops[${i}].phasesDeg must have ${d} entries`)
        return reg.apply1(phaseGate(ph.map((x) => (x * Math.PI) / 180)), q)
      }
      case "CSUM":
      case "CZ": {
        const q2 = int(o.q2, `ops[${i}].q2`, 0, n - 1)
        if (q2 === q) bad(`ops[${i}]: control and target must differ`)
        return pow(o.gate === "CSUM" ? csum(d) : cz(d), p, (u) => reg.apply2(u, q, q2))
      }
      case "MEASURE":
        measurements.push({ op: i, q, outcome: reg.measure(q, rng) })
        return
    }
  })
  const probs = reg.probabilities()
  const shots = int(body.shots ?? 0, "shots", 0, LIMITS.maxShots)
  const counts = shots ? reg.sample(shots, rng) : null
  const basis = probs.map((p, idx) => ({ idx, digits: reg.digitsOf(idx), p, amp: reg.amps[idx] })).filter((b) => b.p > 1e-12)
  return {
    ok: true,
    label: QUDIT_SIM_LABEL,
    d, n, init,
    seeded,
    norm: Math.sqrt(reg.amps.reduce((s, a) => s + cAbs2(a), 0)),
    nonzero: basis,
    marginals: Array.from({ length: n }, (_, q) => reg.marginal(q)),
    measurements,
    shots,
    counts: counts ? counts.map((c, idx) => ({ idx, digits: reg.digitsOf(idx), count: c })).filter((x) => x.count > 0) : null,
    oam: oamBasis(d),
  }
}

export function runAction(body: Record<string, unknown>) {
  switch (body.action) {
    case "encode": return encode(body)
    case "decode": return decode(body, false)
    case "verify": return decode(body, true)
    case "spectral": return spectral(body)
    case "sigil_encode": return sigilEncode(body)
    case "sigil_decode": return sigilDecode(body)
    case "channel": return channel(body)
    case "simulate": return simulate(body)
    default: return bad(`unknown action; use one of ${describe().actions.join(", ")}`)
  }
}
