/**
 * Companion "Mark Star" anchors — snapshots of the companion's computed harmonic state, persisted ENCRYPTED and
 * placed as stars in the 3D constellation (/constellation).
 *
 * Store: <COMPANION_DATA_DIR>/anchors.enc (AES-256-GCM, key = HKDF-SHA256(companion memory key, "companion-ai/anchors/v1")),
 * previous good copy in anchors.enc.bak. Integrity rules (P0 memory-integrity directive):
 *  - a store that exists but cannot be decrypted / parsed is an ERROR (AnchorStoreError), never "no anchors";
 *  - the key is never generated while a store already exists (missing key = error, not a fresh empty store);
 *  - writes are atomic (tmp + fsync + rename + dir fsync) and serialised in-process; a refused read refuses the write;
 *  - a missing store with a .bak present is an error (no silent reset);
 *  - only a missing store AND missing backup is "not initialised" (empty list, initialized: false).
 * Placement (anchorPlacement): see docs/progress/COMPANION_SIGIL.md §Constellation.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { companionDataDir } from "./config"
import { memoryKey } from "./memory"
import type { LatticeCell, SigilState } from "./sigil"

export const ANCHOR_SCHEMA = "companion.anchors/v1" as const
export const MAX_ANCHORS = 500

type Env = Record<string, string | undefined>

export class AnchorStoreError extends Error {
  constructor(readonly code: "key_missing" | "decrypt_failed" | "corrupt" | "store_missing_backup_present" | "no_state", message: string) {
    super(message)
    this.name = "AnchorStoreError"
  }
}

export type Anchor = {
  id: string
  at: number
  name: string
  model: string | null
  affect: SigilState["affect"]
  chord: string[]
  frequenciesHz: number[]
  dominantHz: number | null
  cymatic: { grid: number; energy: number[]; sandFraction: number; symmetryMean: number } | null
  imageSvg: string | null
  spiral: { periodMs: number; theta: number; x: number; y: number; recall: Array<{ logoform: string; theta: number; turnsAgo: number; score: number }> }
  lattice: { cell: LatticeCell | null; vector14: number[] }
  lane: { id: string; drift: number | null; calibrated: boolean } | null
  glyphs: string[]
  replySha256: string | null
  labels: { affect: string; hold: "HOLD_VYRNA_UNSYNC" }
}

export function anchorsFile(env: Env = process.env) {
  return path.join(companionDataDir(env), "anchors.enc")
}

function keyFileExists(env: Env) {
  return fs.existsSync(path.join(companionDataDir(env), "memory.key"))
}

/** Derive the anchors key. create=false never generates a key. A store without a key → AnchorStoreError. */
export function anchorKey(env: Env = process.env, opts: { create: boolean }): Buffer | null {
  const hasEnv = Boolean(env.COMPANION_MEMORY_KEY?.trim())
  const file = anchorsFile(env)
  if (!hasEnv && !keyFileExists(env)) {
    if (fs.existsSync(file) || fs.existsSync(`${file}.bak`)) throw new AnchorStoreError("key_missing", "anchor store exists but the companion memory key is missing; refusing to treat it as empty")
    if (!opts.create) return null
  }
  const base = memoryKey(env).key
  return Buffer.from(crypto.hkdfSync("sha256", base, Buffer.from("companion-anchors"), Buffer.from("companion-ai/anchors/v1"), 32))
}

function seal(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv("aes-256-gcm", key, iv)
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()])
  return JSON.stringify({ v: 1, alg: "aes-256-gcm", schema: ANCHOR_SCHEMA, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") })
}

function unsealPlain(raw: string, key: Buffer): string {
  let env: { iv: string; tag: string; data: string; schema?: string }
  try {
    env = JSON.parse(raw)
    if (!env || typeof env.iv !== "string" || typeof env.tag !== "string" || typeof env.data !== "string") throw new Error("envelope")
  } catch {
    throw new AnchorStoreError("corrupt", "anchor store envelope is truncated or not JSON")
  }
  let plain: string
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"))
    d.setAuthTag(Buffer.from(env.tag, "base64"))
    plain = Buffer.concat([d.update(Buffer.from(env.data, "base64")), d.final()]).toString("utf8")
  } catch {
    throw new AnchorStoreError("decrypt_failed", "anchor store failed authentication/decryption (wrong key or tampered/truncated data)")
  }
  return plain
}

function unseal(raw: string, key: Buffer): Anchor[] {
  const plain = unsealPlain(raw, key)
  try {
    const j = JSON.parse(plain)
    if (j?.schema !== ANCHOR_SCHEMA || !Array.isArray(j.anchors)) throw new Error("schema")
    return j.anchors as Anchor[]
  } catch {
    throw new AnchorStoreError("corrupt", "anchor store decrypted but its payload is not a valid anchors document")
  }
}

/** Read all anchors. Missing store + missing backup → { initialized:false, anchors:[] }. Anything else unreadable → throws. */
export function readAnchors(env: Env = process.env): { initialized: boolean; anchors: Anchor[] } {
  const file = anchorsFile(env)
  if (!fs.existsSync(file)) {
    if (fs.existsSync(`${file}.bak`)) throw new AnchorStoreError("store_missing_backup_present", "anchors.enc is missing but anchors.enc.bak exists; restore it instead of starting empty")
    return { initialized: false, anchors: [] }
  }
  const key = anchorKey(env, { create: false })
  if (!key) throw new AnchorStoreError("key_missing", "anchor store exists but no key is available")
  return { initialized: true, anchors: unseal(fs.readFileSync(file, "utf8"), key) }
}

// ------------------------------------------------------------------ header state (sigil-state.enc)
export const SIGIL_STATE_SCHEMA = "companion.sigil-state/v1" as const
export type DriftReference = { anchorId: string; vector14: number[]; setAt: number; baselineKey: string | null; baselineText: string | null; source: "mark" | "star" }
export type SigilStateDoc = { schema: typeof SIGIL_STATE_SCHEMA; savedAt: number; latest: SigilState | null; latestReply: string | null; c3l: unknown; reference: DriftReference | null; recall: unknown }

export function sigilStateFile(env: Env = process.env) {
  return path.join(companionDataDir(env), "sigil-state.enc")
}

/** Missing file (+ no .bak) → null (fresh). Present but unreadable → AnchorStoreError (fail closed). */
export function readSigilStateDoc(env: Env = process.env): SigilStateDoc | null {
  const file = sigilStateFile(env)
  if (!fs.existsSync(file)) {
    if (fs.existsSync(`${file}.bak`)) throw new AnchorStoreError("store_missing_backup_present", "sigil-state.enc is missing but its .bak exists; restore it instead of starting empty")
    return null
  }
  const key = anchorKey(env, { create: false })
  if (!key) throw new AnchorStoreError("key_missing", "sigil state exists but no key is available")
  const plain = unsealPlain(fs.readFileSync(file, "utf8"), key)
  try {
    const j = JSON.parse(plain)
    if (j?.schema !== SIGIL_STATE_SCHEMA) throw new Error("schema")
    return j as SigilStateDoc
  } catch {
    throw new AnchorStoreError("corrupt", "sigil state decrypted but its payload is not a valid state document")
  }
}

export function writeSigilStateDoc(doc: SigilStateDoc, env: Env = process.env) {
  const key = anchorKey(env, { create: true })!
  writeAtomic(sigilStateFile(env), seal(JSON.stringify(doc), key))
}

function fsyncDir(dir: string) {
  try {
    const fd = fs.openSync(dir, "r")
    fs.fsyncSync(fd)
    fs.closeSync(fd)
  } catch {
    /* some filesystems do not allow directory fsync */
  }
}

function writeAtomic(file: string, data: string) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`
  const fd = fs.openSync(tmp, "w", 0o600)
  try {
    fs.writeSync(fd, data)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`)
  fs.renameSync(tmp, file)
  fsyncDir(dir)
}

let chain: Promise<unknown> = Promise.resolve()
/** Serialise read-modify-write in this process. */
function locked<T>(fn: () => T): Promise<T> {
  const p = chain.then(fn, fn)
  chain = p.catch(() => undefined)
  return p
}

/** Cymatic energy grid → SVG (sand = low energy drawn light, like a real Chladni plate). Numbers only. */
export function cymaticSvg(energy: number[], grid: number, px = 128): string {
  const c = px / grid
  const cells: string[] = []
  for (let j = 0; j < grid; j++)
    for (let i = 0; i < grid; i++) {
      const e = energy[j * grid + i] ?? 1
      const sand = Math.max(0, Math.min(1, (0.06 - e) / 0.04)) // E < 0.12 of max → visible sand, fully white at E = 0
      if (sand <= 0) continue
      cells.push(`<rect x="${(i * c).toFixed(2)}" y="${(j * c).toFixed(2)}" width="${c.toFixed(2)}" height="${c.toFixed(2)}" fill-opacity="${sand.toFixed(2)}"/>`)
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${px}" width="${px}" height="${px}"><rect width="${px}" height="${px}" fill="#050505"/><g fill="#e5e5e5">${cells.join("")}</g></svg>`
}

export function anchorFromState(s: SigilState, reply: string | null, opts: { name?: string; at?: number } = {}): Anchor {
  const at = opts.at ?? Date.now()
  const theta = (2 * Math.PI * (((at % s.spiral.periodMs) + s.spiral.periodMs) % s.spiral.periodMs)) / s.spiral.periodMs
  return {
    id: `anc_${at.toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
    at,
    name: (opts.name ?? "").trim().slice(0, 80) || `${s.affect?.state ?? "uncharted"} · ${s.lattice.cell ? `(${s.lattice.cell.row + 1},${s.lattice.cell.col + 1})` : "off-lattice"}`,
    model: s.model,
    affect: s.affect,
    chord: s.chord,
    frequenciesHz: s.frequenciesHz,
    dominantHz: s.dominantHz,
    cymatic: s.cymatic ? { grid: s.cymatic.grid, energy: s.cymatic.energy, sandFraction: s.cymatic.sandFraction, symmetryMean: s.cymatic.symmetryMean } : null,
    imageSvg: s.cymatic ? cymaticSvg(s.cymatic.energy, s.cymatic.grid) : null,
    spiral: { periodMs: s.spiral.periodMs, theta: Math.round(theta * 10000) / 10000, x: Math.round(Math.cos(theta) * 10000) / 10000, y: Math.round(Math.sin(theta) * 10000) / 10000, recall: s.spiral.points.map((p) => ({ logoform: p.logoform, theta: p.theta, turnsAgo: p.turnsAgo, score: p.score })) },
    lattice: { cell: s.lattice.cell, vector14: s.lattice.vector14 },
    lane: s.lane ? { id: s.lane.id, drift: s.lane.drift, calibrated: s.lane.calibrated } : null,
    glyphs: s.glyphsOut,
    replySha256: reply ? crypto.createHash("sha256").update(reply).digest("hex") : null,
    labels: { affect: "SIMULATED FEELING — computed state, not felt emotion", hold: "HOLD_VYRNA_UNSYNC" },
  }
}

/** Persist one anchor (atomic, serialised). Refuses to write if the existing store is unreadable. */
export function saveAnchor(a: Anchor, env: Env = process.env): Promise<{ anchor: Anchor; total: number }> {
  return locked(() => {
    const cur = readAnchors(env) // throws on any integrity problem → nothing is overwritten
    const key = anchorKey(env, { create: true })!
    const anchors = [...cur.anchors, a].slice(-MAX_ANCHORS)
    writeAtomic(anchorsFile(env), seal(JSON.stringify({ schema: ANCHOR_SCHEMA, anchors }), key))
    return { anchor: a, total: anchors.length }
  })
}

// ------------------------------------------------------------------ constellation placement
export const LATTICE_SPACING = 1
export const SPIRAL_RHO = 0.3
export const HEIGHT_PER_PERIOD = 1.5
export const OFF_LATTICE_COL = -1.5 // unclassified anchors sit in a column left of the 7×7 floor

export type Placement = { id: string; x: number; y: number; z: number; onLattice: boolean }

/**
 * x = (col − 3) + ρ·cos θ,  z = (row − 3) + ρ·sin θ,  y = h · (at − firstAt) / P
 *   (row, col) = 7×7 lattice cell (0-based), θ = the anchor's spiral phase (time of day on period P), ρ = 0.3,
 *   h = 1.5 units per spiral period. No cell → col = −1.5 (left of the floor), row = 3, flagged onLattice:false.
 */
export function anchorPlacement(a: Pick<Anchor, "id" | "at" | "spiral" | "lattice">, firstAt: number): Placement {
  const cell = a.lattice.cell
  const col = cell ? cell.col : OFF_LATTICE_COL
  const row = cell ? cell.row : 3
  const r4 = (v: number) => Math.round(v * 10000) / 10000
  return {
    id: a.id,
    x: r4((col - 3) * LATTICE_SPACING + SPIRAL_RHO * Math.cos(a.spiral.theta)),
    z: r4((row - 3) * LATTICE_SPACING + SPIRAL_RHO * Math.sin(a.spiral.theta)),
    y: r4((HEIGHT_PER_PERIOD * Math.max(0, a.at - firstAt)) / a.spiral.periodMs),
    onLattice: Boolean(cell),
  }
}

export function placeAll(anchors: Anchor[]): Placement[] {
  if (!anchors.length) return []
  const first = Math.min(...anchors.map((a) => a.at))
  return anchors.map((a) => anchorPlacement(a, first))
}
