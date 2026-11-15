/**
 * Browser IndexedDB cache for entity graphs (UI datasets, map state, normalized entities).
 * Not the sole permanent source — the server store and vault hold the durable copy.
 * Separate database from the legacy CommandHubKeplerDB (lib/storage/kepler-store.ts), which is left as-is.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb"
import type { DatasetProvenance, Entity, EntityGraph, Relationship } from "./types"

interface KeplerEngineDB extends DBSchema {
  graphs: { key: string; value: { graphId: string; createdAt: string; datasets: DatasetProvenance[]; cachedAt: string } }
  entities: { key: string; value: Entity & { graphId: string; cacheKey: string }; indexes: { graphId: string; type: string; name: string } }
  relationships: { key: string; value: Relationship & { graphId: string; cacheKey: string }; indexes: { graphId: string } }
  mapState: { key: string; value: { key: string; value: unknown; updatedAt: string } }
}

export const IDB_NAME = "CommandHubKeplerEngine"
export const IDB_VERSION = 1

export async function openKeplerCache(factory?: IDBFactory): Promise<IDBPDatabase<KeplerEngineDB>> {
  if (factory) (globalThis as any).indexedDB = factory
  return openDB<KeplerEngineDB>(IDB_NAME, IDB_VERSION, {
    upgrade(db) {
      db.createObjectStore("graphs", { keyPath: "graphId" })
      const e = db.createObjectStore("entities", { keyPath: "cacheKey" })
      e.createIndex("graphId", "graphId")
      e.createIndex("type", "type")
      e.createIndex("name", "name")
      const r = db.createObjectStore("relationships", { keyPath: "cacheKey" })
      r.createIndex("graphId", "graphId")
      db.createObjectStore("mapState", { keyPath: "key" })
    },
  })
}

export async function cacheGraph(db: IDBPDatabase<KeplerEngineDB>, graph: EntityGraph): Promise<void> {
  const tx = db.transaction(["graphs", "entities", "relationships"], "readwrite")
  await tx.objectStore("graphs").put({ graphId: graph.graphId, createdAt: graph.createdAt, datasets: graph.datasets, cachedAt: new Date().toISOString() })
  for (const e of graph.entities) await tx.objectStore("entities").put({ ...e, graphId: graph.graphId, cacheKey: `${graph.graphId}|${e.id}` })
  for (const r of graph.relationships) await tx.objectStore("relationships").put({ ...r, graphId: graph.graphId, cacheKey: `${graph.graphId}|${r.id}` })
  await tx.done
}

export async function readCachedGraph(db: IDBPDatabase<KeplerEngineDB>, graphId: string): Promise<EntityGraph | null> {
  const g = await db.get("graphs", graphId)
  if (!g) return null
  const entities = (await db.getAllFromIndex("entities", "graphId", graphId)).map(({ graphId: _g, cacheKey: _c, ...e }) => e as Entity)
  const relationships = (await db.getAllFromIndex("relationships", "graphId", graphId)).map(({ graphId: _g, cacheKey: _c, ...r }) => r as Relationship)
  return {
    graphId,
    createdAt: g.createdAt,
    datasets: g.datasets,
    entities,
    relationships,
    validation: { ok: true, errors: [], warnings: ["read from IndexedDB cache"] },
    extraction: { rules: true, llm: { attempted: false, model: null, state: "cached", groundedKept: 0, ungroundedDropped: 0 } },
  }
}

/** Re-linking: every cached graph that contains an entity id. */
export async function graphsContaining(db: IDBPDatabase<KeplerEngineDB>, entityId: string): Promise<string[]> {
  const all = await db.getAll("entities")
  return [...new Set(all.filter((e) => e.id === entityId).map((e) => e.graphId))]
}

export async function setMapState(db: IDBPDatabase<KeplerEngineDB>, key: string, value: unknown): Promise<void> {
  await db.put("mapState", { key, value, updatedAt: new Date().toISOString() })
}

export async function getMapState<T = unknown>(db: IDBPDatabase<KeplerEngineDB>, key: string): Promise<T | null> {
  return ((await db.get("mapState", key))?.value as T) ?? null
}
