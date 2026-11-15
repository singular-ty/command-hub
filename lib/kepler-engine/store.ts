/**
 * Server-side durable store for entity graphs (local-data/kepler-engine, gitignored).
 * IndexedDB (idb-cache.ts) is the browser cache; this store is the durable copy.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { appendJsonl, readJsonl, writeJsonFile } from "@/lib/compute-fabric/store"
import type { EntityGraph } from "./types"

let overrideDir: string | null = null
export function setKeplerDataDirForTests(dir: string | null): void {
  overrideDir = dir
}
export function keplerDataDir(env: Record<string, string | undefined> = process.env): string {
  if (overrideDir) return overrideDir
  return env.KEPLER_ENGINE_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "kepler-engine")
}

export interface GraphIndexEntry {
  graphId: string
  createdAt: string
  datasets: Array<{ datasetId: string; filename: string; sha256: string; operation: string | null }>
  entities: number
  relationships: number
}

export function saveGraph(graph: EntityGraph): GraphIndexEntry {
  const dir = keplerDataDir()
  writeJsonFile(path.join(dir, "graphs", `${graph.graphId}.json`), graph)
  const entry: GraphIndexEntry = {
    graphId: graph.graphId,
    createdAt: graph.createdAt,
    datasets: graph.datasets.map((d) => ({ datasetId: d.datasetId, filename: d.filename, sha256: d.sha256, operation: d.operation })),
    entities: graph.entities.length,
    relationships: graph.relationships.length,
  }
  appendJsonl(path.join(dir, "index.jsonl"), entry)
  return entry
}

export function listGraphs(): GraphIndexEntry[] {
  return readJsonl<GraphIndexEntry>(path.join(keplerDataDir(), "index.jsonl"))
}

export function loadGraph(graphId: string): EntityGraph | null {
  if (!/^kg-[0-9a-f-]{36}$/.test(graphId)) return null
  const f = path.join(keplerDataDir(), "graphs", `${graphId}.json`)
  if (!existsSync(f)) return null
  return JSON.parse(readFileSync(f, "utf8")) as EntityGraph
}
