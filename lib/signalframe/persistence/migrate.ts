/**
 * One-time import of legacy localStorage["signalframe_data"] into IndexedDB.
 *
 *   read legacy → validate → write (one transaction) → read-back verify → mark complete
 *
 * Guarantees:
 *  - Idempotent: a completed migration record (migrationVersion >= current) short-circuits.
 *    Writes are keyed puts, so even a concurrent double-run converges to the same records.
 *  - Frame ids (and message ids) are preserved exactly.
 *  - The legacy localStorage key is never written or removed here. It stays as a backup
 *    at least until schema version SCHEMA_VERSION + 1.
 *  - Corrupt records are quarantined verbatim (quarantine store) and reported, never dropped.
 *  - Any failure before "mark complete" leaves legacy data untouched and the migration
 *    incomplete, so it is retried next load.
 */
import { normalizeFrame } from "../normalize"
import { nowIso } from "../timestamps"
import type { Frame } from "@/types/signalframe"
import {
  LEGACY_STORAGE_KEY,
  MIGRATION_VERSION,
  SCHEMA_VERSION,
  type MigrationRecord,
  type QuarantineRecord,
  type SignalFrameDb,
} from "./db"
import { readRecords, toRecords, type SnapshotRecords } from "./store"

export type StorageLike = Pick<Storage, "getItem">

export type MigrationStatus = "migrated" | "already-migrated" | "no-legacy-data" | "verify-failed" | "error"

export type MigrationReport = {
  status: MigrationStatus
  imported: { frames: number; messages: number }
  quarantined: Array<Pick<QuarantineRecord, "kind" | "reason" | "frameId">>
  record?: MigrationRecord
  error?: string
}

/** Test-only fault injection. Never set in app code. */
export type MigrationFaults = { failWrite?: boolean; corruptReadBack?: boolean }

type Validated = {
  frames: Frame[]
  activeFrameId: string | null
  quarantine: QuarantineRecord[]
}

function q(kind: QuarantineRecord["kind"], reason: string, payload: unknown, at: string, frameId?: string): QuarantineRecord {
  let text: string
  try {
    // blobs are the original legacy text; individual records are JSON-serialized verbatim
    text = kind === "blob" && typeof payload === "string" ? payload : JSON.stringify(payload) ?? String(payload)
  } catch {
    text = String(payload)
  }
  return { source: "legacy-localStorage", kind, reason, frameId, payload: text, quarantinedAt: at }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** Pure: validate a legacy JSON string. Good records are normalized; bad ones are quarantined. */
export function validateLegacy(rawText: string, at = nowIso()): Validated {
  const out: Validated = { frames: [], activeFrameId: null, quarantine: [] }
  let data: unknown
  try {
    data = JSON.parse(rawText)
  } catch (err) {
    out.quarantine.push(q("blob", `legacy JSON unparseable: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200), rawText, at))
    return out
  }
  if (!isRecord(data) || !Array.isArray(data.frames)) {
    out.quarantine.push(q("blob", "legacy payload has no frames array", rawText, at))
    return out
  }
  out.activeFrameId = typeof data.activeFrameId === "string" ? data.activeFrameId : null
  const seen = new Set<string>()
  data.frames.forEach((rawFrame, i) => {
    if (!isRecord(rawFrame)) {
      out.quarantine.push(q("frame", `frames[${i}] is not an object`, rawFrame, at))
      return
    }
    const id = rawFrame.id
    if (typeof id !== "string" || !id.trim()) {
      out.quarantine.push(q("frame", `frames[${i}] has no string id`, rawFrame, at))
      return
    }
    if (seen.has(id)) {
      out.quarantine.push(q("frame", `duplicate frame id`, rawFrame, at, id))
      return
    }
    seen.add(id)
    let goodMessages: unknown[] = []
    if (rawFrame.messages !== undefined && !Array.isArray(rawFrame.messages)) {
      out.quarantine.push(q("message", "frame.messages is not an array", rawFrame.messages, at, id))
    } else if (Array.isArray(rawFrame.messages)) {
      const msgIds = new Set<string>()
      for (const [j, m] of rawFrame.messages.entries()) {
        if (!isRecord(m)) {
          out.quarantine.push(q("message", `messages[${j}] is not an object`, m, at, id))
          continue
        }
        const text = typeof m.rawContent === "string" ? m.rawContent : m.content
        if (typeof text !== "string") {
          out.quarantine.push(q("message", `messages[${j}] has no string content`, m, at, id))
          continue
        }
        if (typeof m.id !== "string" || !m.id) {
          out.quarantine.push(q("message", `messages[${j}] has no string id`, m, at, id))
          continue
        }
        if (msgIds.has(m.id)) {
          out.quarantine.push(q("message", `duplicate message id in frame`, m, at, id))
          continue
        }
        msgIds.add(m.id)
        goodMessages.push(m)
      }
    }
    const normalized = normalizeFrame({ ...rawFrame, messages: goodMessages })
    if (normalized) out.frames.push(normalized)
  })
  if (out.activeFrameId && !seen.has(out.activeFrameId)) out.activeFrameId = null
  return out
}

function verify(expected: SnapshotRecords, actual: Awaited<ReturnType<typeof readRecords>>): string | null {
  const exp = new Map(expected.frames.map((f) => [f.id, 0]))
  for (const m of expected.messages) exp.set(m.frameId, (exp.get(m.frameId) || 0) + 1)
  const act = new Map(actual.frames.map((f) => [f.id, 0]))
  for (const m of actual.messages) if (act.has(m.frameId)) act.set(m.frameId, (act.get(m.frameId) || 0) + 1)
  for (const [id, n] of exp) {
    if (!act.has(id)) return `frame ${id} missing after write`
    if (act.get(id) !== n) return `frame ${id}: expected ${n} messages, read back ${act.get(id)}`
  }
  for (const m of expected.messages) {
    const got = actual.messages.find((a) => a.frameId === m.frameId && a.id === m.id)
    if (!got || got.rawContent !== m.rawContent) return `message ${m.frameId}/${m.id} rawContent mismatch after write`
  }
  return null
}

export async function readMigrationRecord(db: SignalFrameDb): Promise<MigrationRecord | undefined> {
  return (await db.get("meta", "migration")) as MigrationRecord | undefined
}

export async function migrateLegacy(opts: {
  db: SignalFrameDb
  storage: StorageLike | null
  now?: () => string
  faults?: MigrationFaults
}): Promise<MigrationReport> {
  const { db } = opts
  const now = opts.now ?? nowIso
  const empty = { frames: 0, messages: 0 }
  try {
    const existing = await readMigrationRecord(db)
    if (existing && existing.migrationVersion >= MIGRATION_VERSION) {
      return { status: "already-migrated", imported: existing.imported, quarantined: [], record: existing }
    }

    let legacyText: string | null = null
    try {
      legacyText = opts.storage?.getItem(LEGACY_STORAGE_KEY) ?? null
    } catch {
      legacyText = null
    }

    const at = now()
    const base: Omit<MigrationRecord, "source" | "imported" | "quarantined" | "verified"> = {
      key: "migration",
      schemaVersion: SCHEMA_VERSION,
      migrationVersion: MIGRATION_VERSION,
      migratedAt: at,
      legacyKey: LEGACY_STORAGE_KEY,
      legacyBackupRetainedUntilSchemaVersion: SCHEMA_VERSION + 1,
    }

    if (legacyText == null) {
      const record: MigrationRecord = { ...base, source: "none", imported: empty, quarantined: 0, verified: true }
      await db.put("meta", record)
      return { status: "no-legacy-data", imported: empty, quarantined: [], record }
    }

    // validate
    const v = validateLegacy(legacyText, at)
    const rec = toRecords({ frames: v.frames, activeFrameId: v.activeFrameId }, at)

    // write — one transaction for data + quarantine
    const tx = db.transaction(["frames", "messages", "layout", "branches", "quarantine"], "readwrite")
    try {
      if (opts.faults?.failWrite) throw new Error("injected write failure")
      await Promise.all([
        ...rec.frames.map((f) => tx.objectStore("frames").put(f)),
        ...rec.messages.map((m) => tx.objectStore("messages").put(m)),
        ...rec.branches.map((b) => tx.objectStore("branches").put(b)),
        tx.objectStore("layout").put(rec.layout),
        ...v.quarantine.map((qr) => tx.objectStore("quarantine").add(qr)),
      ])
      await tx.done
    } catch (err) {
      try {
        tx.abort()
      } catch {
        /* already finished */
      }
      await tx.done.catch(() => undefined)
      return { status: "error", imported: empty, quarantined: [], error: `write failed: ${err instanceof Error ? err.message : String(err)}` }
    }

    // read-back verify
    const back = await readRecords(db)
    if (opts.faults?.corruptReadBack && back.messages[0]) back.messages[0] = { ...back.messages[0], rawContent: "\u0000corrupt" }
    const problem = verify(rec, back)
    if (problem) {
      // Remove exactly what this run wrote; legacy key untouched; migration stays incomplete.
      const undo = db.transaction(["frames", "messages", "branches"], "readwrite")
      await Promise.all([
        ...rec.frames.map((f) => undo.objectStore("frames").delete(f.id)),
        ...rec.messages.map((m) => undo.objectStore("messages").delete([m.frameId, m.id])),
        ...rec.branches.map((b) => undo.objectStore("branches").delete(b.childId)),
      ])
      await undo.done
      return { status: "verify-failed", imported: empty, quarantined: [], error: problem }
    }

    // mark complete
    const record: MigrationRecord = {
      ...base,
      source: "legacy-localStorage",
      imported: { frames: rec.frames.length, messages: rec.messages.length },
      quarantined: v.quarantine.length,
      verified: true,
    }
    await db.put("meta", record)
    return {
      status: "migrated",
      imported: record.imported,
      quarantined: v.quarantine.map(({ kind, reason, frameId }) => ({ kind, reason, frameId })),
      record,
    }
  } catch (err) {
    return { status: "error", imported: empty, quarantined: [], error: err instanceof Error ? err.message : String(err) }
  }
}
