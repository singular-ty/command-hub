import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { describe, it, expect, beforeEach } from "vitest"
import { readFileSync } from "fs"
import path from "path"
import {
  openSignalFrameDb,
  LEGACY_STORAGE_KEY,
  MIGRATION_VERSION,
  SCHEMA_VERSION,
  PersistenceUnavailableError,
  type SignalFrameDb,
} from "@/lib/signalframe/persistence/db"
import { migrateLegacy, validateLegacy, readMigrationRecord } from "@/lib/signalframe/persistence/migrate"
import { saveSnapshot, loadSnapshot, readRecords, toRecords } from "@/lib/signalframe/persistence/store"
import { bootPersistence } from "@/lib/signalframe/persistence/boot"

/** Storage spy: records every call so tests can prove the legacy key is never written/removed. */
function spyStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial))
  const calls: string[] = []
  return {
    calls,
    data,
    getItem(k: string) {
      calls.push(`get:${k}`)
      return data.has(k) ? data.get(k)! : null
    },
    setItem(k: string, v: string) {
      calls.push(`set:${k}`)
      data.set(k, v)
    },
    removeItem(k: string) {
      calls.push(`remove:${k}`)
      data.delete(k)
    },
  }
}

const legacyPayload = {
  frames: [
    {
      id: "frame-1731500000000-abc",
      title: "WhisperMesh",
      inputMode: "filtered",
      position: { x: 48, y: 56 },
      size: { width: 520, height: 380 },
      metadata: { syncState: "synced", connectionQuality: "excellent", lastActivity: "2026-11-13T10:00:00.000Z" },
      messages: [
        { id: "m1", content: "hello **world**", sender: "user", type: "text", timestamp: "2026-11-13T10:00:00.000Z" },
        { id: "m2", content: "reply", sender: "ai", type: "text", timestamp: "2026-11-13T10:00:01.000Z" },
      ],
    },
    {
      id: "frame-mirror-xyz",
      title: "WhisperMesh (Mirror)",
      mirrorSourceId: "frame-1731500000000-abc",
      messages: [{ id: "m1-m-xyz", content: "hello **world**", sender: "user", type: "text", timestamp: "2026-11-13T10:00:02.000Z" }],
    },
  ],
  activeFrameId: "frame-mirror-xyz",
}

let factory: IDBFactory
let db: SignalFrameDb
const NOW = () => "2026-11-14T08:30:00.000Z"

beforeEach(async () => {
  factory = new IDBFactory()
  db = await openSignalFrameDb({ factory })
})

describe("schema", () => {
  it("creates all v1 stores with schema versioning", () => {
    expect(db.version).toBe(SCHEMA_VERSION)
    expect([...db.objectStoreNames].sort()).toEqual(["branches", "frames", "layout", "messages", "meta", "quarantine"])
  })
  it("throws PersistenceUnavailableError when IndexedDB is missing", async () => {
    await expect(openSignalFrameDb({ factory: null })).rejects.toBeInstanceOf(PersistenceUnavailableError)
  })
})

describe("legacy migration", () => {
  it("imports frames/messages, preserves ids, records schemaVersion/migrationVersion/migratedAt", async () => {
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) })
    const r = await migrateLegacy({ db, storage, now: NOW })
    expect(r.status).toBe("migrated")
    expect(r.imported).toEqual({ frames: 2, messages: 3 })
    expect(r.record).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      migrationVersion: MIGRATION_VERSION,
      migratedAt: NOW(),
      verified: true,
      legacyKey: LEGACY_STORAGE_KEY,
      legacyBackupRetainedUntilSchemaVersion: SCHEMA_VERSION + 1,
    })
    const snap = await loadSnapshot(db)
    expect(snap.frames.map((f) => f.id)).toEqual(["frame-1731500000000-abc", "frame-mirror-xyz"])
    expect(snap.frames[0].messages.map((m) => m.id)).toEqual(["m1", "m2"])
    expect(snap.frames[0].messages[0].rawContent).toBe("hello **world**")
    expect(snap.frames[0].messages[1].sender).toBe("assistant")
    expect(snap.activeFrameId).toBe("frame-mirror-xyz")
    // stale runtime state not resurrected
    expect(snap.frames[0].metadata.syncState).toBe("unknown")
  })

  it("records branch relationships (mirror + fork)", async () => {
    await migrateLegacy({ db, storage: spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) }) })
    const { branches } = await readRecords(db)
    expect(branches).toEqual([
      expect.objectContaining({ childId: "frame-mirror-xyz", parentId: "frame-1731500000000-abc", kind: "mirror" }),
    ])
    const rec = toRecords({
      frames: [{ ...(await loadSnapshot(db)).frames[0], id: "fork-1", forkSourceId: "frame-1731500000000-abc" }],
      activeFrameId: null,
    })
    expect(rec.branches).toEqual([expect.objectContaining({ childId: "fork-1", parentId: "frame-1731500000000-abc", kind: "fork" })])
  })

  it("is idempotent: second run is a no-op and data is unchanged", async () => {
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) })
    const first = await migrateLegacy({ db, storage, now: NOW })
    const before = await readRecords(db)
    const second = await migrateLegacy({ db, storage, now: () => "2030-01-01T00:00:00.000Z" })
    const after = await readRecords(db)
    expect(first.status).toBe("migrated")
    expect(second.status).toBe("already-migrated")
    expect(after).toEqual(before)
    expect((await readMigrationRecord(db))?.migratedAt).toBe(NOW()) // not rewritten
  })

  it("concurrent double-run (React StrictMode) converges without duplicates", async () => {
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) })
    await Promise.all([migrateLegacy({ db, storage }), migrateLegacy({ db, storage })])
    const { frames, messages } = await readRecords(db)
    expect(frames).toHaveLength(2)
    expect(messages).toHaveLength(3)
  })

  it("never writes or removes the legacy key (backup retained)", async () => {
    const text = JSON.stringify(legacyPayload)
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: text })
    await migrateLegacy({ db, storage })
    await migrateLegacy({ db, storage })
    expect(storage.calls.filter((c) => !c.startsWith("get:"))).toEqual([])
    expect(storage.data.get(LEGACY_STORAGE_KEY)).toBe(text)
  })

  it("no legacy data → marks complete with source none", async () => {
    const r = await migrateLegacy({ db, storage: spyStorage({}) })
    expect(r.status).toBe("no-legacy-data")
    expect(r.record?.source).toBe("none")
  })
})

describe("corrupt-record quarantine", () => {
  const corrupt = {
    frames: [
      legacyPayload.frames[0],
      "not-a-frame",
      { title: "no id" },
      { ...legacyPayload.frames[1], id: "frame-1731500000000-abc" }, // duplicate id
      {
        id: "frame-partial",
        messages: [
          { id: "ok", content: "fine", sender: "user", type: "text", timestamp: "2026-11-13T10:00:00Z" },
          { id: "nocontent", sender: "user" },
          42,
        ],
      },
      { id: "frame-badmsgs", messages: "oops" },
    ],
  }

  it("quarantines bad records verbatim, imports the good ones, reports counts", async () => {
    const r = await migrateLegacy({ db, storage: spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(corrupt) }) })
    expect(r.status).toBe("migrated")
    expect(r.imported.frames).toBe(3) // frame-1…, frame-partial, frame-badmsgs
    expect(r.quarantined.map((q) => q.reason)).toEqual([
      "frames[1] is not an object",
      "frames[2] has no string id",
      "duplicate frame id",
      "messages[1] has no string content",
      "messages[2] is not an object",
      "frame.messages is not an array",
    ])
    const stored = await db.getAll("quarantine")
    expect(stored).toHaveLength(6)
    expect(stored[0].payload).toBe(JSON.stringify("not-a-frame"))
    expect(JSON.parse(stored[1].payload)).toEqual({ title: "no id" })
    const snap = await loadSnapshot(db)
    expect(snap.frames.find((f) => f.id === "frame-partial")?.messages.map((m) => m.id)).toEqual(["ok"])
    expect((await readMigrationRecord(db))?.quarantined).toBe(6)
  })

  it("unparseable legacy JSON is quarantined as a blob, not dropped", async () => {
    const r = await migrateLegacy({ db, storage: spyStorage({ [LEGACY_STORAGE_KEY]: "{not json" }) })
    expect(r.quarantined).toEqual([expect.objectContaining({ kind: "blob" })])
    expect((await db.getAll("quarantine"))[0].payload).toBe("{not json")
  })

  it("validateLegacy is pure and does not throw on garbage", () => {
    expect(() => validateLegacy("null")).not.toThrow()
    expect(validateLegacy("null").quarantine).toHaveLength(1)
  })
})

describe("failure does not destroy old state", () => {
  it("write failure: legacy untouched, nothing imported, migration incomplete, retried next run", async () => {
    const text = JSON.stringify(legacyPayload)
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: text })
    const r = await migrateLegacy({ db, storage, faults: { failWrite: true } })
    expect(r.status).toBe("error")
    expect(storage.data.get(LEGACY_STORAGE_KEY)).toBe(text)
    expect(await readMigrationRecord(db)).toBeUndefined()
    expect((await readRecords(db)).frames).toEqual([])
    const retry = await migrateLegacy({ db, storage })
    expect(retry.status).toBe("migrated")
  })

  it("read-back verify failure: written records removed, legacy untouched, not marked complete", async () => {
    const text = JSON.stringify(legacyPayload)
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: text })
    const r = await migrateLegacy({ db, storage, faults: { corruptReadBack: true } })
    expect(r.status).toBe("verify-failed")
    expect(storage.data.get(LEGACY_STORAGE_KEY)).toBe(text)
    expect(await readMigrationRecord(db)).toBeUndefined()
    const { frames, messages } = await readRecords(db)
    expect(frames).toEqual([])
    expect(messages).toEqual([])
  })

  it("boot falls back to in-memory with a visible notice and shows legacy data read-only", async () => {
    const text = JSON.stringify(legacyPayload)
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: text })
    const noIdb = await bootPersistence({ storage, factory: null })
    expect(noIdb.backend).toBe("memory")
    expect(noIdb.notice).toMatch(/IndexedDB UNAVAILABLE/)
    expect(noIdb.notice).toMatch(/NOT saved/)
    expect(noIdb.state.frames.map((f) => f.id)).toEqual(["frame-1731500000000-abc", "frame-mirror-xyz"])
    const failed = await bootPersistence({ storage, factory: new IDBFactory(), faults: { failWrite: true } })
    expect(failed.backend).toBe("memory")
    expect(failed.notice).toMatch(/migration ERROR/)
    expect(failed.state.frames).toHaveLength(2)
    expect(storage.calls.filter((c) => !c.startsWith("get:"))).toEqual([])
  })

  it("boot uses IndexedDB and surfaces quarantine in the notice", async () => {
    const storage = spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify({ frames: [legacyPayload.frames[0], 7] }) })
    const b = await bootPersistence({ storage, factory: new IDBFactory() })
    expect(b.backend).toBe("indexeddb")
    expect(b.notice).toMatch(/1 corrupt legacy record\(s\) QUARANTINED/)
    b.db?.close()
  })
})

describe("snapshot save/load", () => {
  it("round-trips frames in order with ids, raw content and layout preserved; replaces deleted frames", async () => {
    await migrateLegacy({ db, storage: spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) }) })
    const snap = await loadSnapshot(db)
    const reordered = [snap.frames[1], snap.frames[0]]
    await saveSnapshot(db, { frames: reordered, activeFrameId: snap.frames[0].id })
    const back = await loadSnapshot(db)
    expect(back.frames.map((f) => f.id)).toEqual(reordered.map((f) => f.id))
    expect(back.activeFrameId).toBe(snap.frames[0].id)
    expect(back.frames[1].messages[0].rawContent).toBe("hello **world**")
    await saveSnapshot(db, { frames: [back.frames[0]], activeFrameId: null })
    expect((await loadSnapshot(db)).frames).toHaveLength(1)
    expect((await readRecords(db)).messages.every((m) => m.frameId === back.frames[0].id)).toBe(true)
  })

  it("forked frames may reuse message ids without colliding (composite key)", async () => {
    const base = (await (async () => {
      await migrateLegacy({ db, storage: spyStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPayload) }) })
      return loadSnapshot(db)
    })()).frames[0]
    const fork = { ...base, id: "fork-1", forkSourceId: base.id, messages: base.messages.map((m) => ({ ...m })) }
    await saveSnapshot(db, { frames: [base, fork], activeFrameId: null })
    const { messages } = await readRecords(db)
    expect(messages.filter((m) => m.id === "m1")).toHaveLength(2)
  })
})

describe("hook wiring", () => {
  it("useSignalFrame no longer writes signalframe_data to localStorage", () => {
    const hook = readFileSync(path.resolve(__dirname, "../../hooks/useSignalFrame.ts"), "utf8")
    expect(hook).not.toMatch(/localStorage\.setItem/)
    expect(hook).not.toMatch(/localStorage\.removeItem/)
    expect(hook).toMatch(/bootPersistence\(/)
    expect(hook).toMatch(/saveSnapshot\(/)
  })
})
