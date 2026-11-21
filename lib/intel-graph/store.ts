/**
 * Persistent store for the intel graph: local-data/intel-graph/graph.json (gitignored).
 * Starts EMPTY — nothing is seeded; the operator imports real sources.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"
import type { IntelGraph } from "./model"
import { emptyGraph } from "./merge"

let dirOverride: string | null = null
export function setIntelGraphDirForTests(dir: string | null): void {
  dirOverride = dir
}
export function intelGraphDir(): string {
  return dirOverride || process.env.INTEL_GRAPH_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "intel-graph")
}
function file(): string {
  return path.join(intelGraphDir(), "graph.json")
}

export const MAX_NODES = 20_000

export function loadIntelGraph(): IntelGraph {
  try {
    const f = file()
    if (!fs.existsSync(f)) return emptyGraph()
    const g = JSON.parse(fs.readFileSync(f, "utf8")) as IntelGraph
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return emptyGraph()
    return g
  } catch {
    return emptyGraph()
  }
}

export function saveIntelGraph(g: IntelGraph): void {
  if (g.nodes.length > MAX_NODES) throw new Error(`graph_too_large: ${g.nodes.length} > ${MAX_NODES}`)
  fs.mkdirSync(intelGraphDir(), { recursive: true, mode: 0o700 })
  const tmp = file() + ".tmp"
  fs.writeFileSync(tmp, JSON.stringify(g), { mode: 0o600 })
  fs.renameSync(tmp, file())
}
