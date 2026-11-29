/**
 * Companion Core — knowledge.* tools over the local index, plus corpus loading. Hub-side wrapper: wires the redaction
 * scanner into the self-contained index.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import type { ToolDef } from "../types"
import { int, obj, str } from "../tools/registry"
import { coreDataDir } from "../store/sqlite"
import { redactText, scanText } from "../redaction/scan"
import { KnowledgeIndex, type CorpusRoot, type Scanner } from "./index"

export const coreScanner: Scanner = {
  // Engineering docs: no heuristic name pass (author credits are intended); secrets/PII still detected.
  scan: (t) => scanText(t, { heuristicNames: false }),
  mask: (t) => redactText(t, {}),
}

export function loadCorpus(root = process.cwd(), env: Record<string, string | undefined> = process.env): CorpusRoot[] {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "config", "companion-core", "approved-corpus.json"), "utf8")) as { roots: CorpusRoot[] }
  const roots = cfg.roots.map((r) => ({ ...r, dir: path.resolve(root, r.dir) }))
  const extra = env.COMPANION_CORE_CORPUS_FILE?.trim()
  if (extra && fs.existsSync(extra)) for (const r of (JSON.parse(fs.readFileSync(extra, "utf8")) as { roots: CorpusRoot[] }).roots) roots.push({ ...r, dir: path.resolve(path.dirname(extra), r.dir) })
  for (const pair of (env.COMPANION_CORE_CORPUS_DIRS ?? "").split(";").map((s) => s.trim()).filter(Boolean)) {
    const i = pair.indexOf("=")
    if (i <= 0) continue
    roots.push({ label: pair.slice(0, i).trim(), dir: path.resolve(pair.slice(i + 1).trim()), include: ["**/*.md"], exclude: ["**/node_modules/**"], approval: "operator-configured COMPANION_CORE_CORPUS_DIRS" })
  }
  return roots
}

let idx: KnowledgeIndex | null = null
export function knowledgeIndex(): KnowledgeIndex {
  if (!idx) idx = new KnowledgeIndex(path.join(coreDataDir(), "knowledge.db"))
  return idx
}

export const KNOWLEDGE_TOOLS: ToolDef[] = [
  {
    name: "knowledge.search",
    risk: "read",
    description: "Search the approved local engineering knowledge index (BM25). Every hit carries provenance: root, path, heading, source SHA-256, commit",
    parameters: obj({ query: str("search text", 500), k: int("max hits", 1, 30) }, ["query"]),
    run: async (a) => {
      const hits = knowledgeIndex().search(String(a.query), Number(a.k ?? 8))
      return { ok: true, data: { hits, note: hits.length ? undefined : "no matches (or the index has not been built: scripts/companion-core/ingest.mjs)" } }
    },
  },
  { name: "knowledge.stats", risk: "read", description: "What the knowledge index contains: documents per corpus root, chunk count, and documents held for review", parameters: obj(), run: async () => ({ ok: true, data: knowledgeIndex().stats() }) },
]
