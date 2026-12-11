/**
 * Pulsar lifecycle events. The jsonl file is the local record.
 * Each event is also posted on the SignalFrame system bus (metadata only, no bridge args).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { postTeamMessage } from "@/lib/signalframe/team-bus"
import { eventsPath } from "./store"
import { HOLD, type Env, type PulsarEvent, type PulsarEventKind } from "./types"

const MAX_EVENTS = 2000

export function emitPulsarEvent(
  partial: { kind: PulsarEventKind; at: number; scheduleId: string | null; runId: string | null; summary: string },
  env?: Env,
): PulsarEvent {
  const id = `pev_${crypto.randomBytes(8).toString("hex")}`
  const wire = {
    type: "pulsar-event",
    id,
    kind: partial.kind,
    at: partial.at,
    scheduleId: partial.scheduleId,
    runId: partial.runId,
    summary: partial.summary.slice(0, 240),
    hold: HOLD,
    lattice_sync: false as const,
  }
  let busPosted = false
  try {
    const posted = postTeamMessage({ channel: "system", from: "pulsar", body: JSON.stringify(wire) })
    busPosted = posted.ok === true
  } catch {
    busPosted = false
  }
  const event: PulsarEvent = { ...wire, busPosted }
  const file = eventsPath(env)
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.appendFileSync(file, JSON.stringify(event) + "\n", { mode: 0o600 })
  try {
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean)
    if (lines.length > MAX_EVENTS) {
      fs.writeFileSync(file, lines.slice(-1000).join("\n") + "\n", { mode: 0o600 })
    }
  } catch {
    // the append already landed; a trim failure leaves the new row on disk
  }
  return event
}

export function listPulsarEvents(limit = 50, env?: Env): PulsarEvent[] {
  const file = eventsPath(env)
  let lines: string[] = []
  try {
    lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean)
  } catch {
    return []
  }
  const out: PulsarEvent[] = []
  for (const line of lines) {
    try {
      const row = JSON.parse(line) as PulsarEvent
      if (row && typeof row.id === "string" && typeof row.kind === "string") out.push(row)
    } catch {
      // skip a torn line rather than invent an event
    }
  }
  const n = Math.max(1, Math.min(limit, 500))
  return out.slice(-n)
}
