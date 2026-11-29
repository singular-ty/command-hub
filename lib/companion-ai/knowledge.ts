/**
 * Companion AI — knowledge retrieval (BM25 over the scrubbed corpus in local-data/companion/corpus).
 */
import fs from "node:fs"
// @ts-ignore — plain ESM with JSDoc types
import * as bm25 from "./core/bm25.mjs"
// @ts-ignore
import * as corpus from "./core/corpus.mjs"

export interface KnowledgeHit {
  id: string
  pack: string
  source: string
  title: string
  text: string
  score: number
}

type Cache = { mtime: number; index: { size: number; search: (q: string, k?: number, o?: { packs?: string[] }) => KnowledgeHit[] }; packs: Record<string, number> }
let cache: Cache | null = null

function dirMtime(dir: string): number {
  try {
    return Math.max(0, ...fs.readdirSync(dir).map((f) => fs.statSync(`${dir}/${f}`).mtimeMs))
  } catch {
    return 0
  }
}

export function knowledgeIndex(): Cache {
  const dir = corpus.corpusDir()
  const m = dirMtime(dir)
  if (!cache || cache.mtime !== m) {
    const docs = corpus.loadCorpus() as KnowledgeHit[]
    const packs: Record<string, number> = {}
    for (const d of docs) packs[d.pack] = (packs[d.pack] ?? 0) + 1
    cache = { mtime: m, index: bm25.buildIndex(docs) as unknown as Cache["index"], packs }
  }
  return cache
}

export function searchKnowledge(q: string, k = 6, packs?: string[]): KnowledgeHit[] {
  return knowledgeIndex().index.search(q, k, { packs })
}

export function knowledgeStatus() {
  const c = knowledgeIndex()
  let report: unknown = null
  try {
    report = JSON.parse(fs.readFileSync(`${corpus.corpusDir()}/scrub-report.json`, "utf8"))
  } catch {
    /* not built */
  }
  return { chunks: c.index.size, packs: c.packs, scrubReport: report, retrieval: "BM25 lexical (k1=1.2, b=0.75)" }
}
