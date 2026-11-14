/**
 * Snapshot read/write for SignalFrame state in IndexedDB.
 * A save is one readwrite transaction over frames/messages/layout/branches —
 * it either fully commits or leaves the previous snapshot intact.
 */
import type { Frame } from "@/types/signalframe"
import { normalizeLoadedState, type LoadedSignalFrameState } from "../normalize"
import { nowIso } from "../timestamps"
import { SCHEMA_VERSION, type BranchRecord, type FrameRecord, type MessageRecord, type SignalFrameDb } from "./db"

export type SnapshotRecords = {
  frames: FrameRecord[]
  messages: MessageRecord[]
  layout: { key: "workspace"; activeFrameId: string | null; frameOrder: string[]; updatedAt: string }
  branches: BranchRecord[]
}

/** Pure: split live frames into store records. Preserves frame and message ids. */
export function toRecords(state: { frames: Frame[]; activeFrameId: string | null }, at = nowIso()): SnapshotRecords {
  const frames: FrameRecord[] = []
  const messages: MessageRecord[] = []
  const branches: BranchRecord[] = []
  for (const f of state.frames) {
    const { messages: msgs, ...rest } = f
    frames.push({ ...rest, schemaVersion: SCHEMA_VERSION })
    ;(msgs || []).forEach((m, seq) => messages.push({ ...m, frameId: f.id, seq }))
    if (f.mirrorSourceId) branches.push({ childId: f.id, parentId: f.mirrorSourceId, kind: "mirror", recordedAt: at })
    else if (f.forkSourceId) branches.push({ childId: f.id, parentId: f.forkSourceId, kind: "fork", recordedAt: at })
  }
  return {
    frames,
    messages,
    branches,
    layout: { key: "workspace", activeFrameId: state.activeFrameId, frameOrder: state.frames.map((f) => f.id), updatedAt: at },
  }
}

/** Pure: rebuild frames from store records (then normalized like any other boundary input). */
export function fromRecords(r: Pick<SnapshotRecords, "frames" | "messages"> & { layout?: SnapshotRecords["layout"] | null }): LoadedSignalFrameState {
  const byFrame = new Map<string, MessageRecord[]>()
  for (const m of r.messages) {
    const list = byFrame.get(m.frameId) || []
    list.push(m)
    byFrame.set(m.frameId, list)
  }
  const order = r.layout?.frameOrder || []
  const pos = (id: string) => {
    const i = order.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const frames = r.frames
    .slice()
    .sort((a, b) => pos(a.id) - pos(b.id))
    .map(({ schemaVersion: _v, ...f }) => ({
      ...f,
      messages: (byFrame.get(f.id) || [])
        .slice()
        .sort((a, b) => a.seq - b.seq)
        .map(({ frameId: _f, seq: _s, ...m }) => m),
    }))
  return normalizeLoadedState({ frames, activeFrameId: r.layout?.activeFrameId ?? null })
}

export async function writeRecords(db: SignalFrameDb, rec: SnapshotRecords, opts: { replace: boolean }): Promise<void> {
  const tx = db.transaction(["frames", "messages", "layout", "branches"], "readwrite")
  if (opts.replace) {
    await Promise.all([
      tx.objectStore("frames").clear(),
      tx.objectStore("messages").clear(),
      tx.objectStore("branches").clear(),
    ])
  }
  await Promise.all([
    ...rec.frames.map((f) => tx.objectStore("frames").put(f)),
    ...rec.messages.map((m) => tx.objectStore("messages").put(m)),
    ...rec.branches.map((b) => tx.objectStore("branches").put(b)),
    tx.objectStore("layout").put(rec.layout),
  ])
  await tx.done
}

export async function saveSnapshot(db: SignalFrameDb, state: { frames: Frame[]; activeFrameId: string | null }): Promise<void> {
  await writeRecords(db, toRecords(state), { replace: true })
}

export async function readRecords(db: SignalFrameDb): Promise<Omit<SnapshotRecords, "layout"> & { layout: SnapshotRecords["layout"] | null }> {
  const tx = db.transaction(["frames", "messages", "layout", "branches"], "readonly")
  const [frames, messages, layout, branches] = await Promise.all([
    tx.objectStore("frames").getAll(),
    tx.objectStore("messages").getAll(),
    tx.objectStore("layout").get("workspace"),
    tx.objectStore("branches").getAll(),
  ])
  await tx.done
  return { frames, messages, layout: (layout as SnapshotRecords["layout"]) ?? null, branches }
}

export async function loadSnapshot(db: SignalFrameDb): Promise<LoadedSignalFrameState> {
  return fromRecords(await readRecords(db))
}
