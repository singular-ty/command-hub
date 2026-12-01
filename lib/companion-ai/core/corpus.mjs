// @ts-nocheck — plain ESM (also run by node scripts); covered by vitest
/**
 * Companion AI knowledge corpus builder (phase 1 RAG; phase 2 QLoRA dataset is derived from the same chunks).
 *
 * Packs (each is a marketplace add-in, see modules/companion-knowledge-*):
 *   hub          docs/**.md, root *.md, modules/* /module.json, public/registry/modules.json (personal dossiers excluded)
 *   squad        knowledge/companion/squad/*.md
 *   defense      knowledge/companion/defense/*.md  (SS7 + Shadow Brokers DEFENSIVE study, offsec/cyber, OSINT)
 *   humanities   knowledge/companion/humanities/*.md (language, logograms, morphemes, etymology, culture, philosophy,
 *                history, human-behaviour patterns, science)
 *   business     knowledge/companion/business/*.md (market research, sales, investor/CEO "best for least")
 *   devplaybook  knowledge/companion/devplaybook/*.md (how to develop the hub: repo map, conventions, design system, git rules)
 *   curriculum   knowledge/companion/curriculum/*.md (lessons learned from graded curriculum runs, written by the evaluator)
 *   mitre-attack local-data/companion/sources/enterprise-attack.json (downloaded from github.com/mitre/cti)
 *
 * EVERY chunk passes the PII scrubber before it is written. No denylist → refuse (fail closed).
 * Output: local-data/companion/corpus/<pack>.jsonl (chmod 600) + scrub-report.json (counts only).
 */
import fs from "node:fs"
import path from "node:path"
import { compileDenylist, emptyCounts, findSurvivors, loadDenylist, scrubText } from "./scrub.mjs"
import { mitreToChunks } from "./mitre.mjs"

export const PACKS = ["hub", "squad", "defense", "humanities", "business", "devplaybook", "curriculum", "mitre-attack", "operator"]

/** Paths never ingested (personal investigations / evidence / private glyph keys / secrets). */
export const EXCLUDE = [
  /(^|\/)node_modules\//,
  /(^|\/)\.git\//,
  /TUMBLEWEED/i,
  /DOSSIER/i,
  /(^|\/)evidence(\/|$)/i,
  /(^|\/)reclaim/i,
  /GLYPHS_PRIVATE/i,
  /PERSON[-_]RECON/i,
  /GRAPH_SEARCH_HISTORY/i,
  /INTERRUPTION_REPORT/i,
  /S3V3N_METHOD/i,
  /\.env/i,
  /LEGAL\.md$/i,
]

export function corpusDir(cwd = process.cwd()) {
  return path.join(cwd, "local-data", "companion", "corpus")
}

function walk(dir, pred, out = []) {
  let ents = []
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of ents) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, pred, out)
    else if (pred(p)) out.push(p)
  }
  return out
}

/** Split markdown into heading sections, then cap each at ~maxChars on paragraph boundaries. */
export function chunkMarkdown(text, source, pack, maxChars = 1400) {
  const lines = String(text).replace(/\r/g, "").split("\n")
  const sections = []
  let title = path.basename(source)
  let buf = []
  const flush = () => {
    const body = buf.join("\n").trim()
    if (body) sections.push({ title, body })
    buf = []
  }
  for (const l of lines) {
    const m = l.match(/^#{1,4}\s+(.*)$/)
    if (m) {
      flush()
      title = `${path.basename(source)} — ${m[1].trim()}`
    } else buf.push(l)
  }
  flush()
  const chunks = []
  for (const s of sections) {
    const paras = s.body.split(/\n{2,}/)
    let cur = ""
    let part = 0
    const push = () => {
      if (cur.trim().length > 40) chunks.push({ id: `${pack}:${source}#${chunks.length}`, pack, source, title: part ? `${s.title} (${part + 1})` : s.title, text: cur.trim() })
      cur = ""
      part++
    }
    for (const p of paras) {
      if ((cur + "\n\n" + p).length > maxChars && cur) push()
      cur = cur ? `${cur}\n\n${p}` : p
      while (cur.length > maxChars * 1.5) {
        const head = cur.slice(0, maxChars)
        cur = cur.slice(maxChars)
        chunks.push({ id: `${pack}:${source}#${chunks.length}`, pack, source, title: s.title, text: head.trim() })
      }
    }
    push()
  }
  return chunks
}

/** Collect raw (unscrubbed) chunks for one pack. */
export function collectPack(pack, cwd = process.cwd()) {
  const rel = (p) => path.relative(cwd, p).split(path.sep).join("/")
  const ok = (p) => !EXCLUDE.some((re) => re.test(rel(p)))
  if (pack === "hub") {
    const files = [
      ...walk(path.join(cwd, "docs"), (p) => p.endsWith(".md") && ok(p)),
      ...fs.readdirSync(cwd).filter((f) => f.endsWith(".md")).map((f) => path.join(cwd, f)).filter(ok),
    ]
    const chunks = []
    for (const f of files) {
      const t = fs.readFileSync(f, "utf8")
      if (t.length > 400_000) continue
      chunks.push(...chunkMarkdown(t, rel(f), "hub"))
    }
    for (const mf of walk(path.join(cwd, "modules"), (p) => p.endsWith("module.json") && ok(p))) {
      try {
        const m = JSON.parse(fs.readFileSync(mf, "utf8"))
        chunks.push({ id: `hub:${rel(mf)}`, pack: "hub", source: rel(mf), title: `Module ${m.name ?? m.id}`, text: `${m.name ?? m.id} (${m.id}) v${m.version ?? "?"} — route ${m.route ?? "n/a"}. ${m.description ?? ""} Permissions: ${(m.permissions ?? []).join(", ")}.` })
      } catch {
        /* skip invalid */
      }
    }
    try {
      const reg = JSON.parse(fs.readFileSync(path.join(cwd, "public", "registry", "modules.json"), "utf8"))
      for (const m of reg.modules ?? []) chunks.push({ id: `hub:registry:${m.id}`, pack: "hub", source: "public/registry/modules.json", title: `Marketplace add-in ${m.name}`, text: `${m.name} (${m.id}) — ${m.description} Route ${m.route ?? "n/a"}. Category ${m.category ?? "n/a"}.` })
    } catch {
      /* none */
    }
    try {
      const pages = walk(path.join(cwd, "app"), (p) => p.endsWith("page.tsx")).map((p) => "/" + rel(p).replace(/^app\//, "").replace(/\/?page\.tsx$/, ""))
      chunks.push({ id: "hub:routes", pack: "hub", source: "app/**/page.tsx", title: "Command Hub page routes", text: `The hub serves ${pages.length} pages: ${pages.sort().join(", ")}` })
    } catch {
      /* none */
    }
    return chunks
  }
  // operator: s3v3n's own cleaned records, local-only (local-data/ is git-ignored). Text + code files, scrubbed like every pack.
  if (pack === "operator") {
    const dir = path.join(cwd, "local-data", "companion", "operator")
    const TEXT = /\.(md|txt|json|jsonl|csv|tsv|ya?ml|ts|tsx|js|mjs|py|sh)$/i
    const chunks = []
    for (const f of walk(dir, (p) => TEXT.test(p) && !/(^|\/)(node_modules|\.git)\//.test(p))) chunks.push(...chunkMarkdown(fs.readFileSync(f, "utf8"), rel(f), pack))
    return chunks
  }
  if (pack === "mitre-attack") {
    const f = path.join(cwd, "local-data", "companion", "sources", "enterprise-attack.json")
    if (!fs.existsSync(f)) return []
    return mitreToChunks(JSON.parse(fs.readFileSync(f, "utf8"))).chunks
  }
  const dirs = [path.join(cwd, "knowledge", "companion", pack)]
  // curriculum lessons learned are written at runtime into local-data (persisted volume), not into the image
  if (pack === "curriculum") dirs.push(path.join(cwd, "local-data", "companion", "curriculum"))
  const chunks = []
  for (const dir of dirs) for (const f of walk(dir, (p) => p.endsWith(".md"))) chunks.push(...chunkMarkdown(fs.readFileSync(f, "utf8"), rel(f), pack))
  return chunks
}

/**
 * Build (or rebuild) packs. Fails closed without a denylist.
 * @param {{ packs?: string[], cwd?: string, env?: Record<string,string|undefined>, denyTerms?: string[], outDir?: string }} [opts]
 */
export function buildCorpus(opts = {}) {
  const cwd = opts.cwd ?? process.cwd()
  const env = opts.env ?? process.env
  const terms = opts.denyTerms ?? loadDenylist(env, cwd)?.terms ?? null
  if (!terms || !terms.length) return { ok: false, error: "pii_denylist_missing", detail: "Create local-data/companion/pii-denylist.json ({\"terms\":[...]}, chmod 600) or set COMPANION_PII_DENYLIST." }
  const deny = compileDenylist({ terms })
  const outDir = opts.outDir ?? corpusDir(cwd)
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 })
  const packs = (opts.packs ?? PACKS).filter((p) => PACKS.includes(p))
  const report = { builtAt: new Date().toISOString(), denylistTerms: deny.terms.length, packs: /** @type {Record<string, any>} */ ({}), totals: { chunks: 0, chars: 0, redactions: 0 }, survivors: /** @type {Record<string, number>} */ ({}) }
  for (const pack of packs) {
    const raw = collectPack(pack, cwd)
    const counts = emptyCounts()
    const lines = []
    let chars = 0
    for (const c of raw) {
      const s = { ...c, title: scrubText(c.title, deny, counts), text: scrubText(c.text, deny, counts), source: scrubText(c.source, deny, counts) }
      chars += s.text.length
      lines.push(JSON.stringify(s))
    }
    const file = path.join(outDir, `${pack}.jsonl`)
    fs.writeFileSync(file, lines.join("\n") + (lines.length ? "\n" : ""), { mode: 0o600 })
    const surv = findSurvivors(lines.join("\n"), deny)
    for (const [k, v] of Object.entries(surv)) report.survivors[k] = (report.survivors[k] ?? 0) + v
    report.packs[pack] = { chunks: lines.length, chars, redactions: counts.total, generic: counts.generic, denylistHits: Object.keys(counts.denylist).length, denylistRedactions: Object.values(counts.denylist).reduce((a, b) => a + b, 0), survivors: surv }
    report.totals.chunks += lines.length
    report.totals.chars += chars
    report.totals.redactions += counts.total
  }
  const ok = Object.keys(report.survivors).length === 0
  fs.writeFileSync(path.join(outDir, "scrub-report.json"), JSON.stringify({ ...report, ok }, null, 2), { mode: 0o600 })
  return { ok, report }
}

/** Verify every corpus file on disk against the denylist + generic patterns. */
export function verifyCorpus(opts = {}) {
  const cwd = opts.cwd ?? process.cwd()
  const terms = opts.denyTerms ?? loadDenylist(opts.env ?? process.env, cwd)?.terms ?? null
  const dir = opts.outDir ?? corpusDir(cwd)
  if (!fs.existsSync(dir)) return { ok: true, files: 0, survivors: {}, note: "no corpus built" }
  if (!terms || !terms.length) return { ok: false, files: 0, survivors: {}, error: "pii_denylist_missing" }
  const deny = compileDenylist({ terms })
  const survivors = {}
  let files = 0
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    files++
    const hits = findSurvivors(fs.readFileSync(path.join(dir, f), "utf8"), deny)
    for (const [k, v] of Object.entries(hits)) survivors[`${f}:${k}`] = v
  }
  return { ok: Object.keys(survivors).length === 0, files, survivors }
}

/** Load all built chunks (for BM25). */
export function loadCorpus(cwd = process.cwd(), dir = corpusDir(cwd)) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".jsonl"))) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (!line.trim()) continue
      try {
        out.push(JSON.parse(line))
      } catch {
        /* skip */
      }
    }
  }
  return out
}

/** Phase-2 QLoRA dataset (chat-format JSONL) derived ONLY from scrubbed chunks — answers are source text, never invented. */
export function makeQloraDataset(opts = {}) {
  const cwd = opts.cwd ?? process.cwd()
  const chunks = loadCorpus(cwd)
  const outDir = path.join(cwd, "local-data", "companion", "qlora")
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 })
  const sys = opts.system ?? "You are the Command Hub companion: a big-picture, connect-the-dots thinker. Answer from the hub's knowledge."
  const rows = chunks.map((c) => JSON.stringify({ messages: [{ role: "system", content: sys }, { role: "user", content: `Explain: ${c.title}` }, { role: "assistant", content: c.text }], meta: { pack: c.pack, source: c.source } }))
  const file = path.join(outDir, "train.jsonl")
  fs.writeFileSync(file, rows.join("\n") + "\n", { mode: 0o600 })
  return { ok: true, file, rows: rows.length }
}
