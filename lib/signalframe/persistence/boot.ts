/**
 * Decide where SignalFrame state lives for this session and load it.
 *
 *  indexeddb — DB opened, legacy migration done (or already done), snapshot loaded.
 *  memory    — IndexedDB unavailable or migration failed. Legacy localStorage is read
 *              READ-ONLY so nothing is lost from view; changes this session are not saved.
 *              The UI shows `notice`.
 */
import type { LoadedSignalFrameState } from "../normalize"
import { normalizeLoadedState } from "../normalize"
import { LEGACY_STORAGE_KEY, openSignalFrameDb, type SignalFrameDb } from "./db"
import { migrateLegacy, type MigrationFaults, type MigrationReport, type StorageLike } from "./migrate"
import { loadSnapshot } from "./store"

export type PersistenceBackend = "indexeddb" | "memory"

export type PersistenceStatus = {
  backend: PersistenceBackend
  /** Human-visible notice; null when nothing needs the operator's attention. */
  notice: string | null
  migration: MigrationReport | null
}

export type BootResult = PersistenceStatus & { db: SignalFrameDb | null; state: LoadedSignalFrameState }

function readLegacyReadOnly(storage: StorageLike | null): LoadedSignalFrameState {
  try {
    const text = storage?.getItem(LEGACY_STORAGE_KEY)
    return text ? normalizeLoadedState(JSON.parse(text)) : { frames: [], activeFrameId: null }
  } catch {
    return { frames: [], activeFrameId: null }
  }
}

export async function bootPersistence(opts: {
  storage: StorageLike | null
  factory?: IDBFactory | null
  dbName?: string
  faults?: MigrationFaults
}): Promise<BootResult> {
  let db: SignalFrameDb
  try {
    db = await openSignalFrameDb({ factory: opts.factory, name: opts.dbName })
  } catch (err) {
    return {
      backend: "memory",
      db: null,
      migration: null,
      state: readLegacyReadOnly(opts.storage),
      notice: `IndexedDB UNAVAILABLE (${err instanceof Error ? err.message : String(err)}) · in-memory only — changes this session are NOT saved. Legacy localStorage data shown read-only.`,
    }
  }
  const migration = await migrateLegacy({ db, storage: opts.storage, faults: opts.faults })
  if (migration.status === "error" || migration.status === "verify-failed") {
    db.close()
    return {
      backend: "memory",
      db: null,
      migration,
      state: readLegacyReadOnly(opts.storage),
      notice: `IndexedDB migration ${migration.status.toUpperCase()} (${migration.error || "unknown"}) · legacy data kept untouched and shown read-only · in-memory only this session; migration retries next load.`,
    }
  }
  const state = await loadSnapshot(db)
  const notice =
    migration.status === "migrated" && migration.quarantined.length > 0
      ? `Migrated ${migration.imported.frames} frame(s) to IndexedDB · ${migration.quarantined.length} corrupt legacy record(s) QUARANTINED (kept, not loaded) · legacy localStorage backup retained.`
      : null
  return { backend: "indexeddb", db, migration, state, notice }
}
