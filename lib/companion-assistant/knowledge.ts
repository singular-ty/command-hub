/**
 * Companion Assistant — hub knowledge index.
 *
 * Explains hub modules ONLY from text that exists in this repo:
 *   - modules/<id>/module.json             (local module manifests)
 *   - public/registry/modules.json          (signed marketplace index)
 *   - docs/MODULE_STATUS.md route table     (audited per-route status)
 *   - docs/progress/registry/project_registry.json (maturity registry)
 *   - docs/*.md                             (first paragraph of each doc)
 * Every entry keeps its source path. Nothing is paraphrased or invented:
 * the explanation is the verbatim source text plus where it came from.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export type KnowledgeKind = "module" | "registry-module" | "route-status" | "system" | "doc"

export interface KnowledgeEntry {
  /** stable id: kind:key */
  id: string
  kind: KnowledgeKind
  /** lookup keys (lower-case): id, name, route */
  keys: string[]
  title: string
  /** verbatim source text */
  text: string
  /** repo-relative source path */
  source: string
  fields?: Record<string, string>
}

export interface KnowledgeIndex {
  root: string
  builtAt: number
  entries: KnowledgeEntry[]
  counts: Record<KnowledgeKind, number>
  missingSources: string[]
}

function readJson(p: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"))
  } catch {
    return null
  }
}

function norm(s: string): string {
  return s.normalize("NFKC").toLowerCase().trim()
}

function str(v: unknown): string {
  return typeof v === "string" ? v : ""
}

/** First non-heading, non-empty paragraph of a markdown file (verbatim). */
export function firstParagraph(md: string): string {
  // skip attribution-only paragraphs ("Designed by …", "Author: …") — they don't describe the module
  const paras = splitParagraphs(md)
  return paras.find((p) => !/^(\*\*)?(designed by|author|christian wilford)\b/i.test(p)) ?? ""
}

function splitParagraphs(md: string): string[] {
  const paras: string[] = []
  const lines = md.split(/\r?\n/)
  const out: string[] = []
  let inFence = false
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line.startsWith("```")) {
      inFence = !inFence
      if (out.length) paras.push(out.splice(0).join(" "))
      continue
    }
    if (inFence) continue
    if (!line.trim() || /^#{1,6}\s/.test(line) || /^>\s*$/.test(line) || /^[-*_]{3,}$/.test(line.trim())) {
      if (out.length) paras.push(out.splice(0).join(" "))
      if (paras.length >= 4) break
      continue
    }
    out.push(line.trim())
  }
  if (out.length) paras.push(out.join(" "))
  return paras
}

function firstHeading(md: string): string | null {
  const m = md.match(/^#\s+(.+)$/m)
  return m ? m[1].trim() : null
}

/** Parse markdown table rows `| Module | Route | Status | What's needed |`. */
export function parseStatusTable(md: string): Array<{ module: string; route: string; status: string; needed: string }> {
  const rows: Array<{ module: string; route: string; status: string; needed: string }> = []
  let inTable = false
  for (const line of md.split(/\r?\n/)) {
    if (/^\|\s*Module\s*\|\s*Route\s*\|\s*Status\s*\|/i.test(line)) {
      inTable = true
      continue
    }
    if (!inTable) continue
    if (!line.startsWith("|")) {
      inTable = false
      continue
    }
    if (/^\|\s*-{2,}/.test(line)) continue
    const cells = line.split("|").slice(1, -1).map((c) => c.trim())
    if (cells.length < 3) continue
    rows.push({
      module: cells[0],
      route: cells[1].replace(/`/g, ""),
      status: cells[2],
      needed: cells[3] ?? "",
    })
  }
  return rows
}

export function buildKnowledgeIndex(root: string = process.cwd(), now: number = Date.now()): KnowledgeIndex {
  const entries: KnowledgeEntry[] = []
  const missing: string[] = []

  // 1) local module manifests
  const modDir = path.join(root, "modules")
  if (fs.existsSync(modDir)) {
    for (const d of fs.readdirSync(modDir).sort()) {
      const p = path.join(modDir, d, "module.json")
      if (!fs.existsSync(p)) continue
      const m = readJson(p) as Record<string, unknown> | null
      if (!m) continue
      const id = str(m.id) || d
      const name = str(m.name) || id
      const route = str(m.route)
      entries.push({
        id: `module:${id}`,
        kind: "module",
        keys: [id, name, route].filter(Boolean).map(norm),
        title: name,
        text: str(m.description),
        source: path.posix.join("modules", d, "module.json"),
        fields: { route, version: str(m.version), enabled: String(m.enabled ?? "") },
      })
    }
  } else missing.push("modules/")

  // 2) signed marketplace index
  const regPath = path.join(root, "public", "registry", "modules.json")
  const reg = readJson(regPath) as { modules?: Array<Record<string, unknown>> } | null
  if (reg?.modules) {
    for (const m of reg.modules) {
      const id = str(m.id)
      if (!id) continue
      entries.push({
        id: `registry-module:${id}`,
        kind: "registry-module",
        keys: [id, str(m.name), str(m.route)].filter(Boolean).map(norm),
        title: str(m.name) || id,
        text: str(m.description),
        source: "public/registry/modules.json",
        fields: { route: str(m.route), version: str(m.version) },
      })
    }
  } else missing.push("public/registry/modules.json")

  // 3) audited route status table
  const statusPath = path.join(root, "docs", "MODULE_STATUS.md")
  if (fs.existsSync(statusPath)) {
    for (const r of parseStatusTable(fs.readFileSync(statusPath, "utf8"))) {
      const text = `Status: ${r.status}.${r.needed ? ` What's needed: ${r.needed}` : ""}`
      entries.push({
        id: `route-status:${r.route || r.module}`,
        kind: "route-status",
        keys: [r.module, r.route].filter(Boolean).map(norm),
        title: r.module,
        text,
        source: "docs/MODULE_STATUS.md",
        fields: { route: r.route, status: r.status },
      })
    }
  } else missing.push("docs/MODULE_STATUS.md")

  // 4) maturity registry
  const prPath = path.join(root, "docs", "progress", "registry", "project_registry.json")
  const pr = readJson(prPath) as { systems?: Array<Record<string, unknown>> } | null
  if (pr?.systems) {
    for (const s of pr.systems) {
      const id = str(s.id)
      const name = str(s.name)
      if (!id) continue
      const nameKeys = name.split("/").map((x) => x.trim()).filter(Boolean)
      entries.push({
        id: `system:${id}`,
        kind: "system",
        keys: [id, name, ...nameKeys].map(norm),
        title: name,
        text: `Maturity: ${str(s.maturity)}. ${str(s.claim_status)}`.trim(),
        source: "docs/progress/registry/project_registry.json",
        fields: {
          maturity: str(s.maturity),
          plane: str(s.plane),
          repo: str(s.repo),
          path: str(s.path),
          tests: str(s.tests),
        },
      })
    }
  } else missing.push("docs/progress/registry/project_registry.json")

  // 5) top-level docs
  const docsDir = path.join(root, "docs")
  if (fs.existsSync(docsDir)) {
    for (const f of fs.readdirSync(docsDir).sort()) {
      if (!f.endsWith(".md")) continue
      const md = fs.readFileSync(path.join(docsDir, f), "utf8")
      const stem = f.replace(/\.md$/, "")
      const heading = firstHeading(md) ?? stem
      const para = firstParagraph(md)
      if (!para) continue
      entries.push({
        id: `doc:${stem}`,
        kind: "doc",
        keys: [stem, stem.replace(/[_-]+/g, " "), heading].map(norm),
        title: heading,
        text: para,
        source: path.posix.join("docs", f),
      })
    }
  } else missing.push("docs/")

  const counts = { module: 0, "registry-module": 0, "route-status": 0, system: 0, doc: 0 } as Record<KnowledgeKind, number>
  for (const e of entries) counts[e.kind]++
  return { root, builtAt: now, entries, counts, missingSources: missing }
}

const STOP = new Set(
  "a an and are as at be by does do for from how i in is it me module of on or tell the this to what which who why with you your explain about hub".split(" "),
)

export function tokenize(s: string): string[] {
  return norm(s)
    .replace(/[^\p{L}\p{N}/\s_-]+/gu, " ")
    .split(/[\s_-]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Whole-word / whole-phrase containment (so "nex" does not match "nonexistent"). */
export function containsPhrase(haystack: string, phrase: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(phrase)}($|[^\\p{L}\\p{N}])`, "u").test(haystack)
}

export interface KnowledgeHit {
  entry: KnowledgeEntry
  score: number
  exact: boolean
}

/** Rank entries: exact key match first, then token overlap over keys+title+text. */
export function searchKnowledge(index: KnowledgeIndex, query: string, limit = 5): KnowledgeHit[] {
  const q = norm(query)
  const qTokens = tokenize(query)
  const hits: KnowledgeHit[] = []
  for (const e of index.entries) {
    const exact = e.keys.some((k) => k.length >= 3 && (q === k || containsPhrase(q, k)))
    const hay = new Set(tokenize([e.keys.join(" "), e.title, e.text].join(" ")))
    const keyTokens = new Set(tokenize(e.keys.join(" ") + " " + e.title))
    let score = 0
    for (const t of qTokens) {
      if (keyTokens.has(t)) score += 3
      else if (hay.has(t)) score += 1
    }
    if (exact) score += 10
    if (score > 0) hits.push({ entry: e, score, exact })
  }
  hits.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
  return hits.slice(0, limit)
}

export interface Explanation {
  found: boolean
  query: string
  /** verbatim excerpts with sources; empty when nothing matched */
  excerpts: Array<{ title: string; kind: KnowledgeKind; text: string; source: string; fields?: Record<string, string> }>
  /** deterministic text assembled only from excerpts */
  text: string
}

export function explain(index: KnowledgeIndex, query: string, limit = 4): Explanation {
  const hits = searchKnowledge(index, query, limit)
  if (!hits.length) {
    return {
      found: false,
      query,
      excerpts: [],
      text: `No hub doc, module manifest, or registry entry matches "${query}". I won't describe it without a source.`,
    }
  }
  const excerpts = hits.map((h) => ({
    title: h.entry.title,
    kind: h.entry.kind,
    text: h.entry.text,
    source: h.entry.source,
    fields: h.entry.fields,
  }))
  const text = excerpts
    .map((x) => {
      const route = x.fields?.route ? ` (${x.fields.route})` : ""
      return `${x.title}${route} — ${x.text || "(source has no description)"}\n  source: ${x.source}`
    })
    .join("\n\n")
  return { found: true, query, excerpts, text }
}

let cached: KnowledgeIndex | null = null
export function getKnowledgeIndex(opts: { refresh?: boolean; root?: string } = {}): KnowledgeIndex {
  if (!cached || opts.refresh || (opts.root && opts.root !== cached.root)) cached = buildKnowledgeIndex(opts.root)
  return cached
}
