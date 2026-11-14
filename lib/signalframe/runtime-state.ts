/**
 * SignalFrame per-frame runtime state — truth-only transitions.
 *
 * A frame starts UNKNOWN. It only moves to another state when the hook has
 * real transport evidence (a team-bus POST/GET result, a peer event received
 * over BroadcastChannel/SSE). Nothing here invents connectivity.
 *
 * syncState describes the WhisperMesh team-bus relay for this frame:
 *   unknown    — nothing measured yet (new frame, reloaded frame, mirror/fork copy)
 *   connecting — a bus probe is in flight (initial history fetch)
 *   syncing    — a SEND relay request is in flight
 *   synced     — last relay POST acked ok by /api/signalframe/messages, or a peer
 *                event was received for this frame (LOCAL MULTI-TAB, lattice_sync: false)
 *   offline    — last bus request failed at the network layer
 *   error      — bus responded but rejected / returned !ok
 *
 * connectionQuality is derived ONLY from a measured bus round-trip time.
 * No measurement → "unknown".
 */
import type { FrameMetadata } from "@/types/signalframe"

export type SyncState = FrameMetadata["syncState"]
export type ConnectionQuality = FrameMetadata["connectionQuality"]

export const INITIAL_RUNTIME_STATE: Readonly<Pick<FrameMetadata, "syncState" | "connectionQuality">> = Object.freeze({
  syncState: "unknown",
  connectionQuality: "unknown",
})

/** Thresholds (ms) for bus RTT → quality. Engineering placeholders, documented, not validated SLAs. */
export const RTT_THRESHOLDS_MS = { excellent: 150, good: 500, poor: 1500 } as const

export function qualityFromRtt(rttMs: number | null | undefined): ConnectionQuality {
  if (rttMs == null || !Number.isFinite(rttMs) || rttMs < 0) return "unknown"
  if (rttMs <= RTT_THRESHOLDS_MS.excellent) return "excellent"
  if (rttMs <= RTT_THRESHOLDS_MS.good) return "good"
  if (rttMs <= RTT_THRESHOLDS_MS.poor) return "poor"
  return "critical"
}

export type RelayEvidence =
  | { kind: "network-error" }
  | { kind: "response"; ok: boolean; rttMs: number | null }

/**
 * Map the outcome of a real team-bus request to runtime state.
 * Seat/LLM reply success is reported separately in the message stream and
 * does NOT change bus sync state or connection quality.
 */
export function stateFromRelay(e: RelayEvidence): Pick<FrameMetadata, "syncState" | "connectionQuality"> {
  if (e.kind === "network-error") return { syncState: "offline", connectionQuality: "unknown" }
  if (!e.ok) return { syncState: "error", connectionQuality: qualityFromRtt(e.rttMs) }
  return { syncState: "synced", connectionQuality: qualityFromRtt(e.rttMs) }
}

/** Persisted runtime state is from a previous session → stale → reset on load. */
export function resetRuntimeState<T extends Partial<FrameMetadata>>(meta: T): T & typeof INITIAL_RUNTIME_STATE {
  return { ...meta, ...INITIAL_RUNTIME_STATE }
}
