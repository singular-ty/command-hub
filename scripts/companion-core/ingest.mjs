#!/usr/bin/env node
/**
 * Build/refresh the Companion Core knowledge index from the APPROVED corpus (config/companion-core/approved-corpus.json
 * + COMPANION_CORE_CORPUS_FILE extra roots JSON + COMPANION_CORE_CORPUS_DIRS). Incremental by SHA-256. Docs with high-severity personal/secret findings are held.
 *   node scripts/companion-core/ingest.mjs [--db local-data/companion-core/knowledge.db] [--json]
 * Needs Node ≥ 22.18 (TypeScript type stripping). Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { KnowledgeIndex } from "../../lib/companion-core/knowledge/index.ts"
import { redactText, scanText } from "../../lib/companion-core/redaction/scan.ts"

const args = process.argv.slice(2)
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
const root = process.cwd()
const dataDir = process.env.COMPANION_CORE_DATA_DIR?.trim() || path.join(root, "local-data", "companion-core")
const dbFile = path.resolve(opt("--db", path.join(dataDir, "knowledge.db")))
const cfg = JSON.parse(fs.readFileSync(path.join(root, "config/companion-core/approved-corpus.json"), "utf8"))
const roots = cfg.roots.map((r) => ({ ...r, dir: path.resolve(root, r.dir) }))
const extra = process.env.COMPANION_CORE_CORPUS_FILE?.trim()
if (extra && fs.existsSync(extra)) for (const r of JSON.parse(fs.readFileSync(extra, "utf8")).roots) roots.push({ ...r, dir: path.resolve(path.dirname(extra), r.dir) })
for (const pair of (process.env.COMPANION_CORE_CORPUS_DIRS ?? "").split(";").map((s) => s.trim()).filter(Boolean)) {
  const i = pair.indexOf("=")
  if (i > 0) roots.push({ label: pair.slice(0, i).trim(), dir: path.resolve(pair.slice(i + 1).trim()), include: ["**/*.md"], exclude: ["**/node_modules/**"], approval: "operator-configured COMPANION_CORE_CORPUS_DIRS" })
}
const idx = new KnowledgeIndex(dbFile)
const t0 = Date.now()
const report = idx.ingest(roots, { scan: (t) => scanText(t, { heuristicNames: false }), mask: (t) => redactText(t, {}) })
const stats = idx.stats()
idx.close()
const out = { ok: true, db: dbFile, ms: Date.now() - t0, ...report, docs: stats.docs, totalChunks: stats.chunks }
if (args.includes("--json")) console.log(JSON.stringify(out, null, 2))
else {
  console.log(`knowledge index: ${dbFile}`)
  for (const r of report.roots) console.log(`  root ${r.label}: ${r.files} candidate files @ ${r.commit ?? "no git"}`)
  console.log(`  indexed ${report.indexed}, unchanged ${report.unchanged}, removed ${report.removed}, held ${report.held.length}, new chunks ${report.chunks}, total chunks ${stats.chunks} (${out.ms} ms)`)
  for (const h of report.held.slice(0, 50)) console.log(`  HELD ${h.root}:${h.path} — ${h.reason}`)
}
