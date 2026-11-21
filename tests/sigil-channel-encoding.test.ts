/**
 * Sigil encoding layer: glyph / tone / cymatic / affect / packet round trips and real math checks.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { localEmbed } from "@/lib/llm"
import { ByteReader, ByteWriter } from "@/lib/sigil-channel/encoding/bytes"
import { cosineSim, decodeGlyph, encodeGlyph, makeGlyph, quantize, dequantize } from "@/lib/sigil-channel/encoding/glyph"
import { analyzeTone, classify, decodeTone, encodeTone, midiToHz, roughness, toneFromVector } from "@/lib/sigil-channel/encoding/tone"
import {
  computePattern,
  cymaticFromTone,
  decodeCymatic,
  encodeCymatic,
  modeField,
  modeFrequencyHz,
  nearestMode,
  plateUnitHz,
  zeroContour,
} from "@/lib/sigil-channel/encoding/cymatic"
import { AFFECT_LABEL, computeAffect, qualityFromMusic21 } from "@/lib/sigil-channel/encoding/affect"
import { buildPacket, decodePacketBytes, encodePacket, fromBase64, interpretPacket, toBase64 } from "@/lib/sigil-channel/encoding/packet"
import { setSigilChannelDataDirForTests } from "@/lib/sigil-channel/store"
import { createIdentity, loadPublicIdentity, loadSecretIdentity } from "@/lib/sigil-channel/identity"
import { openSealed, openSession, seal } from "@/lib/sigil-channel/crypto"

const glyphOf = (text: string) => makeGlyph({ label: text, source: "embed", provider: "local", model: "hashed-ngram-test", vector: localEmbed(text) })

describe("glyph layer", () => {
  it("int8 quantisation keeps cosine >= 0.999 and unit norm", () => {
    for (const t of ["ansuz", "the sun sigil", "Σ source signature", "ward of returning"]) {
      const v = localEmbed(t)
      const { scale, q } = quantize(v)
      const back = dequantize(scale, q)
      expect(back.length).toBe(v.length)
      expect(cosineSim(v, back)).toBeGreaterThan(0.999)
      expect(Math.hypot(...back)).toBeCloseTo(1, 6)
    }
  })

  it("encode/decode round-trips label, provenance and vector", () => {
    const g = { ...glyphOf("ward of returning"), sigilId: "sg_abc_0", source: "sigil2vec-index" as const }
    const bytes = encodeGlyph(g).done()
    const r = new ByteReader(bytes)
    const d = decodeGlyph(r)
    r.end()
    expect(d.label).toBe(g.label)
    expect(d.source).toBe("sigil2vec-index")
    expect(d.sigilId).toBe("sg_abc_0")
    expect(d.provider).toBe("local")
    expect(cosineSim(d.vector, g.vector)).toBeGreaterThan(0.999)
  })

  it("rejects non-finite, zero and oversized vectors", () => {
    expect(() => makeGlyph({ label: "x", source: "embed", provider: "p", model: "m", vector: [1, Number.NaN] })).toThrow()
    expect(() => makeGlyph({ label: "x", source: "embed", provider: "p", model: "m", vector: [0, 0] })).toThrow()
    expect(() => makeGlyph({ label: "x", source: "embed", provider: "p", model: "m", vector: new Array(5000).fill(1) })).toThrow()
  })
})

describe("tone layer", () => {
  it("12-TET frequencies are exact", () => {
    expect(midiToHz(69)).toBe(440)
    expect(midiToHz(60)).toBeCloseTo(261.6256, 4)
    expect(midiToHz(81)).toBeCloseTo(880, 9)
  })

  it("classifies interval sets (incl. inversions and sus by bass)", () => {
    const cases: Array<[number[], string]> = [
      [[60, 64, 67], "major triad"],
      [[60, 63, 67], "minor triad"],
      [[60, 63, 66], "diminished triad"],
      [[60, 64, 68], "augmented triad"],
      [[60, 64, 67, 70], "dominant seventh"],
      [[60, 64, 67, 71], "major seventh"],
      [[60, 63, 67, 70], "minor seventh"],
      [[60, 63, 66, 70], "half-diminished seventh"],
      [[60, 63, 66, 69], "diminished seventh"],
      [[60, 62, 67], "suspended second"],
      [[60, 65, 67], "suspended fourth"],
      [[64, 67, 72], "major triad"],
      [[60, 61, 62], "unclassified"],
    ]
    for (const [m, q] of cases) expect(classify(m).quality, m.join(",")).toBe(q)
    expect(classify([64, 67, 72]).rootMidi % 12).toBe(0)
  })

  it("Sethares roughness orders consonance correctly", () => {
    const major = roughness([60, 64, 67].map((m) => midiToHz(m)))
    const minor = roughness([60, 63, 67].map((m) => midiToHz(m)))
    const dim = roughness([60, 63, 66].map((m) => midiToHz(m)))
    const cluster = roughness([60, 61, 62].map((m) => midiToHz(m)))
    expect(major).toBeLessThan(dim)
    expect(minor).toBeLessThan(dim)
    expect(dim).toBeLessThan(cluster)
    expect(analyzeTone({ midi: [60, 61, 62], a4Hz: 440 }).roughnessNorm).toBe(1)
  })

  it("derives a deterministic chord from the glyph vector and round-trips it", () => {
    const v = glyphOf("the sun sigil").vector
    const t1 = toneFromVector(v)
    const t2 = toneFromVector(v)
    expect(t1).toEqual(t2)
    expect(t1.midi.length).toBeGreaterThanOrEqual(3)
    expect(t1.midi[0]).toBeGreaterThanOrEqual(60)
    expect(t1.midi[0]).toBeLessThanOrEqual(71)
    expect(Math.max(...t1.midi) - t1.midi[0]).toBeLessThan(12)
    const r = new ByteReader(encodeTone(t1).done())
    expect(decodeTone(r)).toEqual(t1)
  })

  it("rejects an out-of-range tuning reference", () => {
    const bad = new ByteWriter().u8(1).u16(1000).u8(60).done()
    expect(() => decodeTone(new ByteReader(bad))).toThrow(/tuning/)
  })
})

describe("cymatic layer", () => {
  it("plate eigenfrequencies follow the Kirchhoff formula (f_mn = f_nm, f12/f11 = 5/2)", () => {
    expect(plateUnitHz()).toBeGreaterThan(20)
    expect(plateUnitHz()).toBeLessThan(35)
    expect(modeFrequencyHz(1, 2)).toBeCloseTo(modeFrequencyHz(2, 1), 9)
    expect(modeFrequencyHz(1, 2) / modeFrequencyHz(1, 1)).toBeCloseTo(2.5, 9)
  })

  it("nearest mode is truly nearest and reports detune", () => {
    const f = midiToHz(60)
    const nm = nearestMode(f)
    const k = f / plateUnitHz()
    for (let m = 1; m <= 24; m++) for (let n = m; n <= 24; n++) expect(Math.abs(nm.m ** 2 + nm.n ** 2 - k)).toBeLessThanOrEqual(Math.abs(m * m + n * n - k) + 1e-9)
    expect(nm.detuneCents).toBeCloseTo(1200 * Math.log2(nm.modeHz / f), 9)
  })

  it("nodal segments lie on the zero set of the mode field", () => {
    const mode = { m: 2, n: 5, sign: 1 as const }
    const segs = zeroContour((x, y) => modeField(mode, x, y), 96)
    expect(segs.length).toBeGreaterThan(50)
    let worst = 0
    for (const [x1, y1, x2, y2] of segs) {
      worst = Math.max(worst, Math.abs(modeField(mode, x1, y1)), Math.abs(modeField(mode, x2, y2)))
    }
    expect(worst).toBeLessThan(0.05)
  })

  it("a degenerate pair (m,n)+(n,m) is symmetric under transpose; energy is deterministic", () => {
    const tone = { midi: [60], a4Hz: 440 }
    const spec = { plateId: 1, modes: [{ m: 1, n: 3, sign: 1 as const, amp: 1 }] }
    const p1 = computePattern(spec, tone, 64)
    const p2 = computePattern(spec, tone, 64)
    expect(p1.symmetry.transpose).toBeGreaterThan(0.999)
    expect(p1.energySha256).toBe(p2.energySha256)
    expect(p1.energy.length).toBe(64 * 64)
    expect(Math.max(...p1.energy)).toBe(1)
    expect(p1.sandFraction).toBeGreaterThan(0)
  })

  it("encode/decode round-trip reproduces the identical pattern", () => {
    const tone = toneFromVector(glyphOf("ward of returning").vector)
    const spec = cymaticFromTone(tone)
    const back = decodeCymatic(new ByteReader(encodeCymatic(spec).done()))
    expect(back).toEqual(spec)
    expect(computePattern(back, tone, 48).energySha256).toBe(computePattern(spec, tone, 48).energySha256)
  })
})

describe("affect layer (SIMULATED FEELING)", () => {
  const pat = (midi: number[]) => computePattern(cymaticFromTone({ midi, a4Hz: 440 }), { midi, a4Hz: 440 }, 32)
  it("maps a consonant major triad to resolved and a cluster to dissonant, always labelled not-felt", () => {
    const maj = computeAffect(analyzeTone({ midi: [60, 64, 67], a4Hz: 440 }), pat([60, 64, 67]))
    const clu = computeAffect(analyzeTone({ midi: [60, 61, 62], a4Hz: 440 }), pat([60, 61, 62]))
    expect(maj.state).toBe("resolved")
    expect(clu.state).toBe("dissonant")
    expect(clu.tension).toBeGreaterThan(maj.tension)
    for (const a of [maj, clu]) {
      expect(a.felt).toBe(false)
      expect(a.label).toBe(AFFECT_LABEL)
    }
  })
  it("prefers a music21 quality when it maps exactly, else the TS classifier", () => {
    expect(qualityFromMusic21("dominant seventh chord")).toBe("dominant seventh")
    expect(qualityFromMusic21("quartal trichord")).toBeNull()
    const a = computeAffect(analyzeTone({ midi: [60, 63, 67], a4Hz: 440 }), pat([60, 63, 67]), "minor triad")
    expect(a.basis.qualitySource).toBe("music21")
    const b = computeAffect(analyzeTone({ midi: [60, 65, 67], a4Hz: 440 }), pat([60, 65, 67]), "quartal trichord")
    expect(b.basis.qualitySource).toBe("ts-interval-classifier")
    expect(b.state).toBe("suspended")
  })
})

describe("sigil packet", () => {
  it("encode/decode round trip with consistent layers", () => {
    const p = buildPacket(glyphOf("Σ source signature"))
    const bytes = encodePacket(p)
    expect(bytes.length).toBeLessThan(600)
    const back = decodePacketBytes(fromBase64(toBase64(bytes)))
    expect(back.tone).toEqual(p.tone)
    expect(back.cymatic).toEqual(p.cymatic)
    expect(cosineSim(back.glyph.vector, p.glyph.vector)).toBeGreaterThan(0.999)
    const d = interpretPacket(back, { grid: 32 })
    expect(d.consistency).toEqual({ toneMatchesGlyph: true, cymaticMatchesTone: true })
    expect(d.affect.felt).toBe(false)
  })

  it("flags a packet whose tone was swapped (layers disagree)", () => {
    const p = buildPacket(glyphOf("Σ source signature"))
    const forged = { ...p, tone: { midi: p.tone.midi.map((m) => m + 1), a4Hz: 440 } }
    const d = interpretPacket(decodePacketBytes(encodePacket(forged)), { grid: 16 })
    expect(d.consistency.toneMatchesGlyph).toBe(false)
    expect(d.consistency.cymaticMatchesTone).toBe(false)
  })

  it("rejects bad magic, truncation and trailing bytes", () => {
    const bytes = encodePacket(buildPacket(glyphOf("ansuz")))
    const badMagic = bytes.slice()
    badMagic[0] = 0
    expect(() => decodePacketBytes(badMagic)).toThrow(/magic/)
    expect(() => decodePacketBytes(bytes.slice(0, bytes.length - 2))).toThrow()
    expect(() => decodePacketBytes(Uint8Array.from([...bytes, 0]))).toThrow(/trailing/)
  })
})

describe("sigil packet inside the sealed channel", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "sigil-enc-"))
    setSigilChannelDataDirForTests(dir)
  })
  afterEach(() => {
    setSigilChannelDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("seal -> open -> decode returns the same glyph/tone/cymatic; tampering is rejected", () => {
    createIdentity("alice")
    createIdentity("bob")
    const alice = loadSecretIdentity("alice")
    const bob = loadSecretIdentity("bob")
    const bobPub = loadPublicIdentity("bob")
    const p = buildPacket(glyphOf("ward of returning"))
    const s = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const sealed = seal(s, alice, bobPub, { typ: "message", text: "glyph attached", at: 1, sigil: toBase64(encodePacket(p)) })
    const tampered = sealed.raw.slice()
    tampered[200] ^= 0x40
    expect(openSealed(tampered, bob).ok).toBe(false)
    const o = openSealed(sealed.raw, bob)
    expect(o.ok).toBe(true)
    if (!o.ok) return
    const back = decodePacketBytes(fromBase64(o.payload.sigil!))
    expect(back.tone).toEqual(p.tone)
    expect(back.cymatic).toEqual(p.cymatic)
    expect(cosineSim(back.glyph.vector, p.glyph.vector)).toBeGreaterThan(0.999)
  })
})
