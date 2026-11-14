/**
 * Boundary normalization for persisted / imported SignalFrame state.
 *
 * Everything read back from localStorage (or an export file) passes through
 * here before it reaches React state. Pure function — no DOM, no storage —
 * so it is unit-testable. It never drops a frame or message; malformed fields
 * are repaired with display-safe values.
 */
import { MESSAGE_ROLES, type Frame, type Message, type MessageRole } from "@/types/signalframe"
import { nowIso, toIsoTimestamp } from "./timestamps"
import { INITIAL_RUNTIME_STATE } from "./runtime-state"
import { processContent, reconcileFrameDisplay } from "./pipeline"

export type LoadedSignalFrameState = {
  frames: Frame[]
  activeFrameId: string | null
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/**
 * Map any stored sender value onto the single MessageRole dialect.
 * - legacy "ai" -> "assistant"
 *   (except legacy "ai" + type "system", which were app-generated notices -> "system")
 * - missing / unrecognised -> "system" (neutral; never attributed to a model)
 */
export function normalizeRole(value: unknown, type?: unknown): MessageRole {
  if (value === "ai") return type === "system" ? "system" : "assistant"
  if (typeof value === "string" && (MESSAGE_ROLES as readonly string[]).includes(value)) return value as MessageRole
  return "system"
}

export function normalizeMessage(raw: unknown): Message | null {
  if (!isRecord(raw)) return null
  // Legacy messages stored `content`; it becomes rawContent (preserved verbatim, never dropped).
  const { content: legacyContent, ...rest } = raw as Record<string, unknown>
  const rawContent =
    typeof raw.rawContent === "string" ? raw.rawContent : typeof legacyContent === "string" ? legacyContent : ""
  const m = rest as unknown as Message
  return {
    ...m,
    // Display is always re-derived on load from rawContent (deterministic); placeholder mode raw,
    // normalizeFrame then applies the frame's mode.
    ...processContent(rawContent, "raw"),
    sender: normalizeRole(raw.sender, raw.type),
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
  const inputMode = raw.inputMode === "raw" ? "raw" : "filtered"
  const [reconciled] = reconcileFrameDisplay([{ inputMode, piiMask: raw.piiMask === true, messages }])
  return {
    ...f,
    inputMode,
    messages: reconciled.messages,
    metadata: {
      ...meta,
      // Persisted sync/quality describe a previous session — never re-display them as current.
      ...INITIAL_RUNTIME_STATE,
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
