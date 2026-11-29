#!/usr/bin/env node
// Build the companion knowledge corpus (PII-scrubbed) and run the redaction gate. Exit 1 if any identifier survives.
//   node scripts/companion/build-corpus.mjs [--packs hub,squad,...] [--mitre] [--qlora]
import fs from "node:fs"
import path from "node:path"
import { buildCorpus, makeQloraDataset, verifyCorpus } from "../../lib/companion-ai/core/corpus.mjs"
import { MITRE_URL, mitreToChunks } from "../../lib/companion-ai/core/mitre.mjs"

const args = process.argv.slice(2)
const packs = args.includes("--packs") ? args[args.indexOf("--packs") + 1].split(",") : undefined
if (args.includes("--mitre")) {
  const r = await fetch(MITRE_URL)
  if (!r.ok) throw new Error(`MITRE HTTP ${r.status}`)
  const raw = await r.text()
  const dir = path.join(process.cwd(), "local-data", "companion", "sources")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir, "enterprise-attack.json"), raw, { mode: 0o600 })
  console.log("MITRE enterprise-attack:", JSON.stringify(mitreToChunks(JSON.parse(raw)).counts))
}
const b = buildCorpus({ packs })
if (!b.ok && b.error) {
  console.error(b.error, b.detail)
  process.exit(2)
}
console.log(JSON.stringify({ totals: b.report.totals, packs: Object.fromEntries(Object.entries(b.report.packs).map(([k, v]) => [k, { chunks: v.chunks, chars: v.chars, redactions: v.redactions, generic: v.generic, denylistRedactions: v.denylistRedactions }])) }, null, 2))
const v = verifyCorpus()
console.log(`redaction gate: ${v.ok ? "PASS" : "FAIL"} (${v.files} files)`, v.ok ? "" : JSON.stringify(v.survivors))
if (args.includes("--qlora")) console.log("qlora dataset:", JSON.stringify(makeQloraDataset()))
process.exit(v.ok && b.ok ? 0 : 1)
