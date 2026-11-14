/**
 * SignalFrame IndexedDB schema (thin wrapper over `idb`).
 *
 * Durable SignalFrame state lives here. localStorage keeps only trivial UI
 * preferences (snap/grid prefs, named tile-layout presets).
 *
 * Stores (schema v1):
 *   frames      keyPath "id"                    frame records without messages (incl. position/size)
 *   messages    keyPath ["frameId","id"]         one record per message; index byFrame; `seq` keeps order
 *   layout      keyPath "key"                   workspace layout: activeFrameId + frame order
 *   branches    keyPath "childId"                mirror/fork relationships; index byParent
 *   meta        keyPath "key"                   migration record, schema info
 *   quarantine  keyPath "id" autoIncrement      corrupt legacy records, kept verbatim for review
 */
import { wrap, type DBSchema, type IDBPDatabase } from "idb"
import type { Frame, Message } from "@/types/signalframe"

export const DB_NAME = "signalframe"
/** Bump on any store/index change; add an upgrade step for each version. */
export const SCHEMA_VERSION = 1
/** Bump when the legacy-import logic changes in a way that should re-run. */
export const MIGRATION_VERSION = 1
export const LEGACY_STORAGE_KEY = "signalframe_data"

export type FrameRecord = Omit<Frame, "messages"> & { schemaVersion: number }
export type MessageRecord = Message & { frameId: string; seq: number }
export type LayoutRecord = { key: "workspace"; activeFrameId: string | null; frameOrder: string[]; updatedAt: string }
export type BranchRecord = { childId: string; parentId: string; kind: "mirror" | "fork"; recordedAt: string }
export type MigrationRecord = {
  key: "migration"
  schemaVersion: number
  migrationVersion: number
  migratedAt: string
  source: "legacy-localStorage" | "none"
  legacyKey: string
  /** Legacy localStorage key is NOT deleted; keep it at least until this schema version ships. */
  legacyBackupRetainedUntilSchemaVersion: number
  imported: { frames: number; messages: number }
  quarantined: number
  verified: boolean
}
export type MetaRecord = MigrationRecord
export type QuarantineRecord = {
  id?: number
  source: "legacy-localStorage"
  kind: "blob" | "frame" | "message"
  reason: string
  frameId?: string
  /** Original record serialized verbatim (JSON) — never parsed back into live state automatically. */
  payload: string
  quarantinedAt: string
}

export interface SignalFrameDB extends DBSchema {
  frames: { key: string; value: FrameRecord }
  messages: { key: [string, string]; value: MessageRecord; indexes: { byFrame: string } }
  layout: { key: string; value: LayoutRecord }
  branches: { key: string; value: BranchRecord; indexes: { byParent: string } }
  meta: { key: string; value: MetaRecord }
  quarantine: { key: number; value: QuarantineRecord }
}

export type SignalFrameDb = IDBPDatabase<SignalFrameDB>

export class PersistenceUnavailableError extends Error {
  constructor(msg = "IndexedDB unavailable") {
    super(msg)
    this.name = "PersistenceUnavailableError"
  }
}

function upgrade(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    db.createObjectStore("frames", { keyPath: "id" })
    const msgs = db.createObjectStore("messages", { keyPath: ["frameId", "id"] })
    msgs.createIndex("byFrame", "frameId")
    db.createObjectStore("layout", { keyPath: "key" })
    const br = db.createObjectStore("branches", { keyPath: "childId" })
    br.createIndex("byParent", "parentId")
    db.createObjectStore("meta", { keyPath: "key" })
    db.createObjectStore("quarantine", { keyPath: "id", autoIncrement: true })
  }
}

/**
 * Open (and create/upgrade) the SignalFrame database.
 * Pass `factory` to inject an IDBFactory (tests); `null` simulates "no IndexedDB".
 */
export async function openSignalFrameDb(opts: { factory?: IDBFactory | null; name?: string } = {}): Promise<SignalFrameDb> {
  const factory =
    opts.factory === undefined ? (typeof indexedDB !== "undefined" ? indexedDB : null) : opts.factory
  if (!factory) throw new PersistenceUnavailableError()
  let req: IDBOpenDBRequest
  try {
    req = factory.open(opts.name ?? DB_NAME, SCHEMA_VERSION)
  } catch (err) {
    throw new PersistenceUnavailableError(err instanceof Error ? err.message : String(err))
  }
  req.onupgradeneeded = (ev) => upgrade(req.result, ev.oldVersion)
  try {
    return (await wrap(req)) as unknown as SignalFrameDb
  } catch (err) {
    throw new PersistenceUnavailableError(err instanceof Error ? err.message : String(err))
  }
}
