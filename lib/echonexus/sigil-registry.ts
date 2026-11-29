/**
 * SIGIL2VEC glyph entity registry (t1350u §07): a glyph is a portable identifier tied to stored definitions,
 * so any model can resolve it without inferring meaning. Entities carry semantic tags, relationships, an optional
 * SIGIL2VEC embedding ref (lib/sigil2vec index entry), an optional geometry ref (GlyphSnap capture / SVG), a version,
 * and an integrity SHA-256 over the canonical entity. Similarity search over embeddings never establishes meaning.
 * Registration is a bridge action (sigil2vec.register = approval_required) — enforced by the API route.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import { readJson, writeJson } from "./store"
import { canonicalJson } from "./whispermesh-envelope"

export interface SigilEntity {
  id: string
  glyph: string
  namespace: string
  type: string
  semantic_tags: string[]
  relationships: string[]
  definition: string
  embedding_ref: string | null
  geometry_ref: string | null
  version: string
  createdAt: string
  updatedAt: string
  integrity: { algorithm: "sha256"; digest: string }
}

const FILE = "sigil-entities.json"
const ID_RE = /^[A-Z0-9][A-Z0-9._-]{2,63}$/

export function entityDigest(e: Omit<SigilEntity, "integrity" | "createdAt" | "updatedAt">): string {
  return crypto.createHash("sha256").update(canonicalJson(e)).digest("hex")
}

export function listSigilEntities(env?: Record<string, string | undefined>): SigilEntity[] {
  return readJson<SigilEntity[]>(FILE, [], env)
}

export function getSigilEntity(id: string, env?: Record<string, string | undefined>): SigilEntity | null {
  return listSigilEntities(env).find((e) => e.id === id) ?? null
}

export function verifySigilEntity(e: SigilEntity): boolean {
  const { integrity, createdAt: _c, updatedAt: _u, ...rest } = e
  return integrity?.algorithm === "sha256" && integrity.digest === entityDigest(rest)
}

export function validateSigilInput(raw: unknown): Omit<SigilEntity, "integrity" | "createdAt" | "updatedAt"> {
  const r = (raw ?? {}) as Record<string, unknown>
  const id = String(r.id ?? "").trim().toUpperCase()
  if (!ID_RE.test(id)) throw new Error("id must be 3-64 chars of A-Z 0-9 . _ - (e.g. SIGIL-ANCHOR-001)")
  const glyph = String(r.glyph ?? "").trim()
  if (!glyph || [...glyph].length > 8) throw new Error("glyph must be 1-8 characters")
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => String(x).trim().slice(0, 48)).filter(Boolean).slice(0, max) : [])
  const version = String(r.version ?? "0.1.0").trim()
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("version must be semver x.y.z")
  return {
    id,
    glyph,
    namespace: String(r.namespace ?? "echonexus.core").trim().slice(0, 64) || "echonexus.core",
    type: String(r.type ?? "symbolic_anchor").trim().slice(0, 48) || "symbolic_anchor",
    semantic_tags: list(r.semantic_tags, 16),
    relationships: list(r.relationships, 24),
    definition: String(r.definition ?? "").trim().slice(0, 4000),
    embedding_ref: r.embedding_ref ? String(r.embedding_ref).slice(0, 120) : null,
    geometry_ref: r.geometry_ref ? String(r.geometry_ref).slice(0, 200) : null,
    version,
  }
}

/** Insert or update (same id must bump version). Caller is responsible for the bridge-policy check. */
export function upsertSigilEntity(raw: unknown, env?: Record<string, string | undefined>): SigilEntity {
  const base = validateSigilInput(raw)
  const all = listSigilEntities(env)
  const now = new Date().toISOString()
  const prev = all.find((e) => e.id === base.id)
  if (prev && prev.version === base.version) throw new Error(`sigil ${base.id} v${base.version} exists; bump version to change it`)
  const ent: SigilEntity = { ...base, createdAt: prev?.createdAt ?? now, updatedAt: now, integrity: { algorithm: "sha256", digest: entityDigest(base) } }
  writeJson(FILE, [...all.filter((e) => e.id !== base.id), ent], env)
  return ent
}

export function searchSigilEntities(q: string, k = 10, env?: Record<string, string | undefined>): SigilEntity[] {
  const s = q.trim().toLowerCase()
  if (!s) return []
  return listSigilEntities(env)
    .map((e) => {
      const hay = [e.glyph, e.id, e.namespace, e.type, ...e.semantic_tags, ...e.relationships, e.definition].join(" ").toLowerCase()
      const score = s.split(/\s+/).filter((t) => t && hay.includes(t)).length + (e.glyph === q.trim() ? 5 : 0)
      return { e, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.e)
}
