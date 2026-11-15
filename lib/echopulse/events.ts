/**
 * EchoPulse → WhisperMesh publication. Uses the existing SignalFrame team bus
 * (system channel) as the transport — no second bespoke bus. Full events are
 * appended to local-data/echopulse/events.jsonl; the bus carries metadata only
 * (event id, type, domain, sha256), never raw signal bytes.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import path from "node:path"
import { appendJsonl, readJsonl } from "@/lib/compute-fabric/store"
import type { EchoPulseEvent } from "./types"

let overrideDir: string | null = null
export function setEchoPulseDataDirForTests(dir: string | null): void {
  overrideDir = dir
}

export function echoPulseDataDir(env: Record<string, string | undefined> = process.env): string {
  if (overrideDir) return overrideDir
  return env.ECHOPULSE_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "echopulse")
}

export function eventsPath(): string {
  return path.join(echoPulseDataDir(), "events.jsonl")
}

export function busSummary(e: EchoPulseEvent): string {
  const f = e.signal.frequencyHz != null ? ` f=${e.signal.frequencyHz}Hz` : ""
  return `[echopulse] ${e.type} ${e.eventId} domain=${e.signal.domain}${f} evidence=${e.evidence} sha256=${e.provenance.sha256.slice(0, 16)}`
}

export interface PublishResult {
  stored: number
  bus: { ok: boolean; posted: number; error?: string }
}

export async function publishEvents(events: EchoPulseEvent[], opts: { bus?: boolean } = {}): Promise<PublishResult> {
  for (const e of events) appendJsonl(eventsPath(), e)
  if (opts.bus === false) return { stored: events.length, bus: { ok: true, posted: 0 } }
  try {
    const { postTeamMessage } = await import("@/lib/signalframe/team-bus")
    let posted = 0
    for (const e of events) {
      const r = postTeamMessage({ channel: "system", from: "echopulse", body: busSummary(e) })
      if (r.ok) posted++
    }
    return { stored: events.length, bus: { ok: true, posted } }
  } catch (err) {
    return { stored: events.length, bus: { ok: false, posted: 0, error: err instanceof Error ? err.message : String(err) } }
  }
}

export function listEvents(limit = 200): EchoPulseEvent[] {
  const all = readJsonl<EchoPulseEvent>(eventsPath())
  return limit > 0 ? all.slice(-limit) : all
}
