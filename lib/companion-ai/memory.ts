/**
 * Companion AI — encrypted glyph memory.
 *
 * The companion's persistence is a Fourier SpiralMemory (lib/harmonic/spiral.ts, GB-81) held in memory and written to
 * disk ONLY as AES-256-GCM ciphertext (spiral.enc). Human-language turns are compiled to glyph nodes (kind + key
 * terms + harmonic signature + 7×7 lattice coordinate) by the shared SIGIL2VEC compiler before they are stored.
 * Also encrypted: the conversation log (sessions.enc) and the "learned" ledger of operator answers (learned.enc).
 * Key: COMPANION_MEMORY_KEY (hex-64 or passphrase) or a generated local-data/companion/memory.key (chmod 600).
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { SpiralMemory, type MemoryEntry } from "@/lib/harmonic/spiral"
import type { GlyphNode } from "@/lib/harmonic/compiler"
import { companionDataDir } from "./config"

type Env = Record<string, string | undefined>

export function memoryKey(env: Env = process.env): { key: Buffer; source: "env" | "file" } {
  const raw = env.COMPANION_MEMORY_KEY?.trim()
  if (raw) {
    const key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : crypto.scryptSync(raw, "companion-ai/memory/v1", 32)
    return { key, source: "env" }
  }
  // On the persistent state volume the key must come from env/vault, never sit beside the ciphertext.
  if (env.COMPANION_STATE_DIR?.trim() && !env.COMPANION_DATA_DIR?.trim())
    throw new Error("COMPANION_STATE_DIR is set: COMPANION_MEMORY_KEY must be provided from env/vault (refusing to write a key file onto the state volume)")
  const f = path.join(companionDataDir(env), "memory.key")
  try {
    const b = Buffer.from(fs.readFileSync(f, "utf8").trim(), "hex")
    if (b.length === 32) return { key: b, source: "file" }
  } catch {
    /* generate */
  }
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const key = crypto.randomBytes(32)
  fs.writeFileSync(f, key.toString("hex"), { mode: 0o600 })
  return { key, source: "file" }
}

export function seal(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv("aes-256-gcm", key, iv)
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()])
  return JSON.stringify({ v: 1, alg: "aes-256-gcm", iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") })
}

export function open(sealed: string, key: Buffer): string {
  const j = JSON.parse(sealed)
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(j.iv, "base64"))
  d.setAuthTag(Buffer.from(j.tag, "base64"))
  return Buffer.concat([d.update(Buffer.from(j.data, "base64")), d.final()]).toString("utf8")
}

function writeSealed(file: string, value: unknown, key: Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, seal(JSON.stringify(value), key), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

function readSealed<T>(file: string, key: Buffer, fallback: T): T {
  try {
    return JSON.parse(open(fs.readFileSync(file, "utf8"), key)) as T
  } catch {
    return fallback
  }
}

export function entryToNode(e: MemoryEntry, index = 0): GlyphNode {
  return {
    schema: "harmonic.glyph-node/v1",
    id: e.id,
    index,
    role: e.role,
    kind: e.kind,
    text: e.text,
    terms: e.terms,
    logoform: e.logoform,
    sha256: e.id,
    vector: e.vector,
    signature: e.signature,
    lattice: e.lattice as GlyphNode["lattice"],
  }
}

export interface Turn {
  at: number
  role: "operator" | "companion" | "action"
  channel: string
  text: string
  affect?: unknown
  tone?: unknown
}
export interface Learned {
  at: number
  question: string
  answer: string
  logoforms: string[]
  terms: string[]
}

/** Encrypted spiral memory + session log + learned ledger. */
export class CompanionMemory {
  readonly spiral: SpiralMemory
  private key: Buffer
  readonly keySource: "env" | "file"
  private dir: string
  turns: Turn[]
  learned: Learned[]
  constructor(env: Env = process.env) {
    this.dir = companionDataDir(env)
    const k = memoryKey(env)
    this.key = k.key
    this.keySource = k.source
    this.spiral = new SpiralMemory(null, { maxEntries: Number(env.COMPANION_MAX_MEMORY) > 0 ? Number(env.COMPANION_MAX_MEMORY) : 20000 })
    const entries = readSealed<MemoryEntry[]>(path.join(this.dir, "spiral.enc"), this.key, [])
    for (const e of entries) this.spiral.add([entryToNode(e)], { provider: e.provider, model: e.model, callId: e.callId, lane: e.lane, atMs: e.atMs })
    this.turns = readSealed<Turn[]>(path.join(this.dir, "sessions.enc"), this.key, [])
    this.learned = readSealed<Learned[]>(path.join(this.dir, "learned.enc"), this.key, [])
  }
  persist() {
    writeSealed(path.join(this.dir, "spiral.enc"), this.spiral.list({ limit: 20000 }), this.key)
    writeSealed(path.join(this.dir, "sessions.enc"), this.turns.slice(-2000), this.key)
    writeSealed(path.join(this.dir, "learned.enc"), this.learned.slice(-5000), this.key)
  }
  addTurn(t: Turn) {
    this.turns.push(t)
  }
  recent(n = 10): Turn[] {
    return this.turns.slice(-n)
  }
  lastCompanionQuestion(): string | null {
    for (let i = this.turns.length - 1; i >= 0; i--) {
      const t = this.turns[i]
      if (t.role === "operator") return null
      if (t.role === "companion") {
        const qs = t.text.match(/[^.!?\n]*\?/g)
        return qs && qs.length ? qs[qs.length - 1].trim() : null
      }
    }
    return null
  }
  forget() {
    this.spiral.clear()
    this.turns = []
    this.learned = []
    this.persist()
  }
  /** Growth metrics — measured counts only. */
  growth() {
    const entries = this.spiral.list({ limit: 20000 })
    const logoforms = new Set(entries.map((e) => e.logoform))
    const terms = new Set(entries.flatMap((e) => e.terms))
    const asked = this.turns.filter((t) => t.role === "companion" && /\?/.test(t.text)).length
    return {
      glyphMemories: entries.length,
      distinctGlyphs: logoforms.size,
      vocabulary: terms.size,
      turns: this.turns.length,
      questionsAsked: asked,
      answersLearned: this.learned.length,
      label: "Measured counts from encrypted memory. A growth path, not a sentience claim — the door stays open.",
    }
  }
}

let singleton: CompanionMemory | null = null
export function getCompanionMemory(): CompanionMemory {
  if (!singleton) singleton = new CompanionMemory()
  return singleton
}
export function resetCompanionMemorySingleton() {
  singleton = null
}
