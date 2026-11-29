/**
 * Echo Sync phases (EchoNexus idea, ported): Prime → Pulse → Pause → Echo, used as the job lifecycle.
 *   gateway call:   Prime = compile + recall + context · Pulse = model call(s) · Pause = anti-drift/tuning (+return-to-self)
 *                   · Echo = re-encode + memory write
 *   constellation:  pending/blocked → Prime · running → Pulse · retry/drift check → Pause · done/failed/skipped → Echo
 * Each phase is a timestamped log entry with measured duration. Names are lifecycle labels, nothing more.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
export const ECHO_PHASES = ["Prime", "Pulse", "Pause", "Echo"] as const
export type EchoPhase = (typeof ECHO_PHASES)[number]
export type EchoEntry = { phase: EchoPhase; atMs: number; ms: number; detail: string }

export class EchoLog {
  readonly entries: EchoEntry[] = []
  private cur: { phase: EchoPhase; atMs: number; detail: string } | null = null
  constructor(private now: () => number = Date.now) {}
  enter(phase: EchoPhase, detail = "") {
    this.close()
    this.cur = { phase, atMs: this.now(), detail }
  }
  note(detail: string) {
    if (this.cur) this.cur.detail = this.cur.detail ? `${this.cur.detail}; ${detail}` : detail
  }
  close() {
    if (!this.cur) return
    this.entries.push({ ...this.cur, ms: this.now() - this.cur.atMs })
    this.cur = null
  }
  done(): EchoEntry[] {
    this.close()
    return this.entries
  }
}

export function phaseForNodeStatus(status: string, attempts = 0): EchoPhase {
  const s = status.toLowerCase()
  if (s === "running") return attempts > 1 ? "Pause" : "Pulse"
  if (["done", "complete", "failed", "drifted", "skipped", "aborted"].includes(s)) return "Echo"
  return "Prime"
}
