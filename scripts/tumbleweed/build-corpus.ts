/**
 * Operation Tumbleweed corpus builder. Runs the Kepler Intelligence Engine rules over
 * the box-local source export (export_sources.py) and writes the committed, text-free outputs:
 *   data/tumbleweed/tumbleweed-entities.csv   one row per entity (the Kepler entity-table dataset)
 *   data/tumbleweed/tumbleweed-citations.csv  one row per (entity, source) citation
 *   data/tumbleweed/tumbleweed-sources.csv    one row per source document / conversation
 *   data/tumbleweed/tumbleweed-relations.csv  stated "mentions" edges + top co-mention candidates
 *   data/tumbleweed/BUILD_MANIFEST.json       input hash, counts, rule version
 * Historical claims are DOCUMENTED (stated in the vault/site), never OBSERVED.
 *
 * Usage: JITI_ALIAS='{"@/":"<repo>/"}' npx jiti scripts/tumbleweed/build-corpus.ts <sources.json> <out-dir>
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { createHash } from "node:crypto"
import path from "node:path"
import { buildEntityGraph } from "../../lib/kepler-engine/pipeline"
import { heimdallCorrelate } from "../../lib/kepler-engine/relationships"
import { toCsv } from "../../lib/echopulse/ingest/csv"
import { KEPLER_PARSER_VERSION } from "../../lib/kepler-engine/types"

const SECRET = /(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_|AKIA[0-9A-Z]{16}|xox[baprs]-|PRIVATE KEY|password\s*[:=])/i

async function main() {
  const [src, outDir] = process.argv.slice(2)
  if (!src || !outDir) throw new Error("usage: build-corpus.ts <sources.json> <out-dir>")
  const bytes = new Uint8Array(readFileSync(src))
  const fixed = new Date("2026-11-21T16:00:00.000Z")  // 2026-11-21 11:00 EST
  const { graph } = await buildEntityGraph(
    [{ bytes, filename: "tumbleweed-sources.json", format: "json", operation: "TUMBLEWEED", source: "box-local export: OneDrive vault site+docs, ChatGPT vault (export_sources.py), Data-Dumps_OperationTumbleweed (ingest_dumps.py)", datasetId: "ds-tumbleweed-sources" }],
    { evidence: "DOCUMENTED", llm: false, now: () => fixed },
  )
  if (!graph.validation.ok) throw new Error(graph.validation.errors.join("; "))
  const recs = (JSON.parse(new TextDecoder().decode(bytes)).records as any[])
  mkdirSync(outDir, { recursive: true })

  // entities: keep entities cited by >= 1 source; vault-only single-mention noise is kept but flagged
  const srcKey = (c: any) => (c ? `${c.kind}|${c.id}` : "unknown")
  const entityRows = graph.entities.map((e) => {
    const sources = new Set(e.mentions.map((m) => srcKey(m.citation)))
    const dates = e.mentions.map((m) => m.citation?.date).filter(Boolean).sort() as string[]
    const kinds = new Set(e.mentions.map((m) => m.citation?.kind ?? "unknown"))
    const methods = new Set(e.mentions.map((m) => m.method))
    return [
      e.id, e.name, e.type, e.evidenceClass, "unverified", e.mentions.length, sources.size,
      [...kinds].sort().join(";"), [...methods].sort().join(";"), dates[0] ?? "", dates[dates.length - 1] ?? "",
      e.aliases.slice(0, 8).join(";"),
      e.geo ? e.geo.lat : "", e.geo ? e.geo.lon : "", e.geo ? e.geo.method : "", e.geo?.geonameId ?? "", e.attributes.scope ?? "",
    ]
  })
  const entityHeader = ["entity_id", "name", "type", "evidence_class", "claim_status", "mention_count", "source_count", "source_kinds", "extraction_methods", "first_cited", "last_cited", "aliases", "latitude", "longitude", "geo_method", "geonameid", "scope"]
  for (const r of entityRows) if (r.some((v) => SECRET.test(String(v)))) throw new Error(`secret-like value in entity row ${r[0]}`)
  writeFileSync(path.join(outDir, "tumbleweed-entities.csv"), toCsv(entityHeader, entityRows))

  const citeRows: any[][] = []
  for (const e of graph.entities) {
    const per = new Map<string, { c: any; n: number }>()
    for (const m of e.mentions) {
      const k = srcKey(m.citation)
      const x = per.get(k) ?? { c: m.citation, n: 0 }
      x.n++
      per.set(k, x)
    }
    for (const { c, n } of per.values()) citeRows.push([e.id, c?.kind ?? "", c?.id ?? "", c?.title ?? "", c?.date ?? "", c?.sha256 ?? "", n, "DOCUMENTED"])
  }
  writeFileSync(path.join(outDir, "tumbleweed-citations.csv"), toCsv(["entity_id", "source_kind", "source_id", "source_title", "source_date", "source_sha256", "mentions", "evidence_class"], citeRows))

  const srcAgg = new Map<string, any>()
  for (const r of recs) {
    const k = `${r.source_kind}|${r.source_id.replace(/#\d+(?:\.\d+)?$/, "")}`
    const x = srcAgg.get(k) ?? { kind: r.source_kind, id: r.source_id.replace(/#\d+(?:\.\d+)?$/, ""), title: r.source_title, first: r.source_date, last: r.source_date, sha: r.source_sha256, records: 0, chars: 0 }
    x.records++
    x.chars += (r.text || "").length
    if (r.source_date && (!x.first || r.source_date < x.first)) x.first = r.source_date
    if (r.source_date && (!x.last || r.source_date > x.last)) x.last = r.source_date
    srcAgg.set(k, x)
  }
  const srcRows = [...srcAgg.values()].sort((a, b) => String(a.first ?? "9").localeCompare(String(b.first ?? "9")) || a.id.localeCompare(b.id)).map((x) => [x.kind, x.id, x.title, x.first ?? "", x.last ?? "", x.sha ?? "", x.records, x.chars])
  writeFileSync(path.join(outDir, "tumbleweed-sources.csv"), toCsv(["source_kind", "source_id", "source_title", "first_date", "last_date", "sha256", "records", "text_chars"], srcRows))

  const byId = new Map(graph.entities.map((e) => [e.id, e]))
  const stated = graph.relationships.filter((r) => r.type === "mentions")
  const cands = graph.relationships.filter((r) => r.type === "co-mentioned" && r.weight >= 3).slice(0, 500)
  const relRows = [...stated, ...cands].map((r) => [r.from, byId.get(r.from)?.name ?? "", r.to, byId.get(r.to)?.name ?? "", r.type, r.evidenceClass, r.candidate ? "candidate" : "stated", r.weight, r.method])
  writeFileSync(path.join(outDir, "tumbleweed-relations.csv"), toCsv(["from_id", "from_name", "to_id", "to_name", "relationship", "evidence_class", "status", "supporting_records", "method"], relRows))

  const corr = heimdallCorrelate(graph.entities, graph.relationships, { topCandidates: 25, maxOverlapPairs: 50 })
  const byType: Record<string, number> = {}
  for (const e of graph.entities) byType[e.type] = (byType[e.type] ?? 0) + 1
  const manifest = {
    builtAt: fixed.toISOString(),
    parserVersion: KEPLER_PARSER_VERSION,
    input: { file: "tumbleweed-sources.json (box-local, not committed: contains raw text)", sha256: createHash("sha256").update(bytes).digest("hex"), records: recs.length },
    sources: { total: srcRows.length, byKind: srcRows.reduce((a: any, r) => ((a[r[0]] = (a[r[0]] ?? 0) + 1), a), {}) },
    entities: { total: graph.entities.length, byType, geocoded: graph.entities.filter((e) => e.geo).length },
    relationships: { stated: stated.length, coMentionCandidatesExported: cands.length, coMentionTotal: graph.relationships.filter((r) => r.type === "co-mentioned").length },
    heimdall: { aliasGroups: corr.aliasGroups.length, repeatedLocations: corr.repeatedLocations.slice(0, 15), topCandidates: corr.candidates.slice(0, 25) },
    evidencePolicy: "Every entity here is DOCUMENTED (named in Christian Wilford's site, notes or vault conversations). claim_status=unverified: statements about these entities have not been independently verified. Nothing is OBSERVED.",
    warnings: graph.validation.warnings.slice(0, 20),
  }
  writeFileSync(path.join(outDir, "BUILD_MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n")
  console.log(JSON.stringify({ entities: manifest.entities, relationships: manifest.relationships, sources: manifest.sources }, null, 1))
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
