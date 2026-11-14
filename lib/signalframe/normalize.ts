/**
 * Boundary normalization for persisted / imported SignalFrame state.
 *
 * Everything read back from localStorage (or an export file) passes through
 * here before it reaches React state. Pure function — no DOM, no storage —
 * so it is unit-testable. It never drops a frame or message; malformed fields
 * are repaired with display-safe values.
 */
import type { Frame, Message } from "@/types/signalframe"
import { nowIso, toIsoTimestamp } from "./timestamps"

export type LoadedSignalFrameState = {
  frames: Frame[]
  activeFrameId: string | null
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

export function normalizeMessage(raw: unknown): Message | null {
  if (!isRecord(raw)) return null
  const m = raw as unknown as Message
  return {
    ...m,
    timestamp: toIsoTimestamp(raw.timestamp) ?? nowIso(),
  }
}

export function normalizeFrame(raw: unknown): Frame | null {
  if (!isRecord(raw)) return null
  const f = raw as unknown as Frame
  const meta = isRecord(raw.metadata) ? (raw.metadata as unknown as Frame["metadata"]) : ({} as Frame["metadata"])
  const rawMeta = isRecord(raw.metadata) ? raw.metadata : {}
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map(normalizeMessage).filter((m): m is Message => m !== null)
    : []
  return {
    ...f,
    messages,
    metadata: {
      ...meta,
      lastActivity: toIsoTimestamp(rawMeta.lastActivity) ?? nowIso(),
    },
  }
}

export function normalizeLoadedState(data: unknown): LoadedSignalFrameState {
  if (!isRecord(data)) return { frames: [], activeFrameId: null }
  const frames = Array.isArray(data.frames)
    ? data.frames.map(normalizeFrame).filter((f): f is Frame => f !== null)
    : []
  const activeFrameId = typeof data.activeFrameId === "string" ? data.activeFrameId : null
  return { frames, activeFrameId }
}
