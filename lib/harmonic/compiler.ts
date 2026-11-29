/**
 * Glyph-node compiler (SIGIL2VEC, phase 1): paragraph → logogram-style glyph nodes.
 *
 * Each sentence/clause becomes one node with
 *   kind      QUESTION | COMMAND | LIST | STATEMENT  (punctuation + leading-verb heuristic, labelled as heuristic)
 *   terms     top content words (stopwords removed, frequency then first-seen order)
 *   logoform  AXIOGLYPH-style canonical form  [KIND/HEAD^MOD,MOD]  — a readable handle, not a compression claim
 *   vector    embedding from the injected SIGIL2VEC embedder (Ollama nomic-embed-text, else local hashed n-gram,
 *             the embedder id is carried and vectors from different embedders are never compared)
 *   signature harmonic signature (signature.ts)
 * USER-ORIGINATED design (paragraph → symbolic node): Christian Wilford (s3v3n), AI Architect, Founder of
 * Singular/ty Defense Solutions, LLC. CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import crypto from "node:crypto"
import type { Embedder } from "@/lib/brain-hemisphere/embedder"
import { signatureOf, type HarmonicSignature } from "./signature"
import { latticeCoord, type LatticeCoord } from "./lattice"

export const GLYPH_NODE_SCHEMA = "harmonic.glyph-node/v1" as const
export const MAX_NODES = 64
export const MAX_NODE_CHARS = 600

export type GlyphKind = "QUESTION" | "COMMAND" | "LIST" | "STATEMENT"
export type GlyphRole = "user" | "assistant" | "system" | "memory"

export type GlyphNode = {
  schema: typeof GLYPH_NODE_SCHEMA
  id: string
  index: number
  role: GlyphRole
  kind: GlyphKind
  text: string
  terms: string[]
  logoform: string
  sha256: string
  vector: number[]
  signature: HarmonicSignature
  /** 7×7 lattice coordinate: spiral type × seven signals (lattice.ts) */
  lattice: LatticeCoord
}

const STOP = new Set(
  "a an the and or but if then so of to in on at by for with from into onto as is are was were be been being am do does did have has had i me my we our you your he she it its they them their this that these those there here what which who whom whose when where why how can could should would will shall may might must not no yes just also very too than about over under up down out off again more most some any all each every both few other such only own same s t don now let lets get got make made please one short sentence briefly brief answer reply respond".split(
    " ",
  ),
)
const COMMAND_VERBS = new Set(
  "add build make create run deploy fix write show list find search set start stop open close delete remove update install push pull merge test check explain tell give send train sync port port load save scan map summarize compare draft read".split(" "),
)

/** Split into clause-level units: sentence punctuation, newlines, list bullets. */
export function segment(text: string): string[] {
  const parts: string[] = []
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const l = line.trim()
    if (!l) continue
    const bullet = /^([-*•]|\d+[.)])\s+/.test(l)
    const body = l.replace(/^([-*•]|\d+[.)])\s+/, "")
    if (bullet) {
      parts.push("\u0000LIST" + body)
      continue
    }
    for (const s of body.split(/(?<=[.!?])\s+(?=\S)/)) if (s.trim()) parts.push(s.trim())
  }
  return parts.slice(0, MAX_NODES)
}

export function termsOf(text: string, k = 3): string[] {
  const words = text.toLowerCase().match(/[a-z0-9][a-z0-9_'-]*/g) ?? []
  const freq = new Map<string, { n: number; first: number }>()
  words.forEach((w, i) => {
    const t = w.replace(/'s$/, "").replace(/^'+|'+$/g, "")
    if (t.length < 2 || STOP.has(t)) return
    const e = freq.get(t)
    if (e) e.n++
    else freq.set(t, { n: 1, first: i })
  })
  return [...freq.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first).slice(0, k).map(([t]) => t)
}

export function kindOf(raw: string): GlyphKind {
  if (raw.startsWith("\u0000LIST")) return "LIST"
  const t = raw.trim()
  if (/\?\s*$/.test(t)) return "QUESTION"
  const first = (t.toLowerCase().match(/^[a-z]+/) ?? [""])[0]
  if (COMMAND_VERBS.has(first)) return "COMMAND"
  return "STATEMENT"
}

export function logoformOf(kind: GlyphKind, terms: string[]): string {
  const up = terms.map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, "")).filter(Boolean)
  const head = up[0] ?? "VOID"
  return `[${kind}/${head}${up.length > 1 ? "^" + up.slice(1).join(",") : ""}]`
}

export type CompileResult = { embedderId: string; embedderKind: "model" | "local"; nodes: GlyphNode[] }

export async function compileGlyphNodes(text: string, embedder: Embedder, role: GlyphRole = "user"): Promise<CompileResult> {
  const raw = segment(String(text ?? ""))
  if (!raw.length) return { embedderId: embedder.id, embedderKind: embedder.kind, nodes: [] }
  const items = raw.map((r) => {
    const kind = kindOf(r)
    const body = r.replace(/^\u0000LIST/, "").slice(0, MAX_NODE_CHARS)
    const terms = termsOf(body)
    return { kind, body, terms, logoform: logoformOf(kind, terms) }
  })
  const vectors = await embedder.embed(items.map((i) => i.body))
  const now = Date.now()
  const nodes = items.map((it, index) => {
    const sha256 = crypto.createHash("sha256").update(`${role}\u0000${it.body}`).digest("hex")
    const vector = vectors[index]
    return {
      schema: GLYPH_NODE_SCHEMA,
      id: `gn_${sha256.slice(0, 16)}`,
      index,
      role,
      kind: it.kind,
      text: it.body,
      terms: it.terms,
      logoform: it.logoform,
      sha256,
      vector,
      signature: signatureOf(vector, embedder.id),
      lattice: latticeCoord(it.body, now),
    } satisfies GlyphNode
  })
  return { embedderId: embedder.id, embedderKind: embedder.kind, nodes }
}

/** Mean of node vectors (L2-normalised) — the paragraph-level glyph. */
export function centroid(nodes: Array<{ vector: number[] }>): number[] {
  if (!nodes.length) return []
  const d = nodes[0].vector.length
  const s = new Array(d).fill(0)
  for (const n of nodes) for (let i = 0; i < d; i++) s[i] += n.vector[i] ?? 0
  const norm = Math.sqrt(s.reduce((a, x) => a + x * x, 0))
  return norm > 0 ? s.map((x) => x / norm) : s
}
