/**
 * Panel seat bus — inter-seat task handoffs logged on the WhisperMesh bus.
 *
 * A seat hands a task to another seat by publishing a `task` message; the
 * receiving seat answers with `result` or `unavailable`. The log (jsonl under
 * the compute-fabric data dir) and the SignalFrame "whisper" channel carry
 * METADATA ONLY: ids, seats, kind, sha256 and length of the body. The body
 * itself is kept in a process-local mailbox until the receiving seat takes it
 * (single use) — prompt/answer text is never written to disk by this module.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, randomUUID } from "node:crypto"
import path from "node:path"
import { appendJsonl, fabricDataDir, readJsonl } from "@/lib/compute-fabric/store"
import { postTeamMessage } from "@/lib/signalframe/team-bus"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type SeatMessageKind = "task" | "result" | "unavailable"

export interface SeatMessage {
  id: string
  at: number
  taskId: string
  from: string
  to: string
  kind: SeatMessageKind
  sha256: string
  chars: number
  /** Short metadata line (never the body). */
  summary: string
  /** Whether the SignalFrame bus write succeeded; the jsonl log is the source of truth. */
  bus: "posted" | "failed"
  hold: typeof HOLD
  lattice_sync: false
}

const mailbox = new Map<string, string>()
const key = (taskId: string, to: string) => `${taskId}\u0000${to}`

export function seatMessagesPath(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "seat-messages.jsonl")
}

export function publishSeatMessage(
  input: { taskId?: string; from: string; to: string; kind: SeatMessageKind; body: string; summary?: string },
  env?: Record<string, string | undefined>,
): SeatMessage {
  const taskId = input.taskId?.trim() || randomUUID()
  const body = input.body ?? ""
  const msg: Omit<SeatMessage, "bus"> = {
    id: randomUUID(),
    at: Date.now(),
    taskId,
    from: input.from.slice(0, 64),
    to: input.to.slice(0, 64),
    kind: input.kind,
    sha256: createHash("sha256").update(body).digest("hex"),
    chars: body.length,
    summary: (input.summary || `${input.kind} ${input.from} → ${input.to}`).slice(0, 200),
    hold: HOLD,
    lattice_sync: false,
  }
  if (input.kind === "task" && body) mailbox.set(key(taskId, msg.to), body)
  let bus: SeatMessage["bus"] = "failed"
  try {
    const r = postTeamMessage({
      channel: "whisper",
      from: `panel:${msg.from}`,
      body: JSON.stringify({ type: "panel-seat-message", ...msg }),
    })
    bus = r.ok ? "posted" : "failed"
  } catch {
    bus = "failed"
  }
  const full: SeatMessage = { ...msg, bus }
  appendJsonl(seatMessagesPath(env), full)
  return full
}

/** Receiving seat takes the handed-off task body once. Returns null if none is waiting. */
export function takeHandoff(taskId: string, to: string): string | null {
  const k = key(taskId, to)
  const body = mailbox.get(k)
  if (body === undefined) return null
  mailbox.delete(k)
  return body
}

export function listSeatMessages(
  opts: { limit?: number; taskId?: string } = {},
  env?: Record<string, string | undefined>,
): SeatMessage[] {
  let all = readJsonl<SeatMessage>(seatMessagesPath(env))
  if (opts.taskId) all = all.filter((m) => m.taskId === opts.taskId)
  const limit = opts.limit ?? 100
  return limit > 0 ? all.slice(-limit) : all
}
