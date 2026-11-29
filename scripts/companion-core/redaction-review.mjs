#!/usr/bin/env node
/**
 * Private-archive redaction REVIEW pipeline (operator approval required; nothing is trained or indexed by this tool).
 *   scan : node scripts/companion-core/redaction-review.mjs scan <archive-dir> --out report.json [--names names.txt] [--allow allow.txt]
 *   apply: node scripts/companion-core/redaction-review.mjs apply <archive-dir> --decisions decisions.json --out <redacted-copy-dir>
 * Reports hold masked excerpts + value ids only (never raw values). apply writes redacted COPIES outside the archive and
 * proves the originals unchanged by hashing before/after.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import { applyDecisions, buildReport } from "../../lib/companion-core/redaction/scan.ts"

const [cmd, dir, ...rest] = process.argv.slice(2)
const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined)
const list = (f) => (f ? fs.readFileSync(f, "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#")) : [])
if (!cmd || !dir || !["scan", "apply"].includes(cmd)) {
  console.error("usage: redaction-review.mjs scan|apply <dir> [--out f] [--names f] [--allow f] [--decisions f]")
  process.exit(2)
}
if (cmd === "scan") {
  const report = buildReport(dir, { names: list(opt("--names")), allow: list(opt("--allow")) })
  const out = opt("--out") ?? "redaction-report.json"
  fs.writeFileSync(out, JSON.stringify(report, null, 2), { mode: 0o600 })
  const held = report.files.filter((f) => f.high > 0).length
  console.log(`scanned ${report.files.length} files → ${out}`)
  console.log(`totals: ${JSON.stringify(report.totals)}`)
  console.log(`files with high-severity findings: ${held}; candidate names for review: ${report.candidateNames.length}`)
} else {
  const decisionsFile = opt("--decisions")
  const out = opt("--out")
  if (!decisionsFile || !out) {
    console.error("apply needs --decisions <json> and --out <dir outside the archive>")
    process.exit(2)
  }
  const r = applyDecisions(dir, out, JSON.parse(fs.readFileSync(decisionsFile, "utf8")))
  console.log(`wrote ${r.written.length} redacted copies to ${r.outDir}; skipped ${r.skipped.length}; originals unchanged: ${r.originalsUnchanged}`)
}
