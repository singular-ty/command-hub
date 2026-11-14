/** Canonical persisted/network timestamp: ISO-8601 string (see lib/signalframe/timestamps.ts). */
export type IsoTimestamp = string

/** Single role dialect for SignalFrame messages. Legacy "ai" is migrated to "assistant" on load. */
export type MessageRole = "user" | "assistant" | "system" | "tool"

export const MESSAGE_ROLES: readonly MessageRole[] = ["user", "assistant", "system", "tool"] as const

/** RAW = source-preserving display; FILTERED = deterministic processor pipeline (lib/signalframe/pipeline.ts). */
export type DisplayMode = "filtered" | "raw"

export interface Citation {
  url: string
  label?: string
  index?: number
  kind: "reference" | "link"
}

export interface ExtractedMetadata {
  chars: number
  words: number
  lines: number
  headings: number
  codeBlocks: number
  codeLanguages: string[]
  links: string[]
}

export interface MessageProcessing {
  mode: DisplayMode
  /** Processor ids that ran successfully, in order. Empty for RAW. */
  processors: string[]
  processorVersions: Record<string, string>
  /** ISO-8601 */
  processedAt: IsoTimestamp
  errors: Array<{ processor: string; message: string }>
  /** true when a processor failed and displayContent fell back to rawContent. */
  fallback: boolean
  extracted?: ExtractedMetadata
  citations?: Citation[]
  audit?: { rawSha256: string; displaySha256: string; rawLength: number; displayLength: number }
  piiMasked?: boolean
}

export interface Message {
  id: string
  /** Original provider / tool / operator text. Never mutated after creation. */
  rawContent: string
  /** Derived from rawContent by the current display mode. Safe to recompute at any time. */
  displayContent: string
  processing: MessageProcessing
  /** ISO-8601. Never assume a Date — use parseTimestamp/formatTimestamp. */
  timestamp: IsoTimestamp
  sender: MessageRole
  type: "text" | "code" | "system"
  metadata?: {
    tokens?: number
    model?: string
    processingTime?: number
  }
}

export interface FrameMetadata {
  sourcePingCount: number
  /** Truth-only: starts "unknown"; see lib/signalframe/runtime-state.ts for transitions. */
  syncState: "unknown" | "connecting" | "syncing" | "synced" | "offline" | "error"
  mirrorStatus: "none" | "mirroring" | "mirrored"
  timestampDrift: number
  /** ISO-8601. Never assume a Date — use parseTimestamp/formatTimestamp. */
  lastActivity: IsoTimestamp
  memoryUsage: number
  /** Derived only from a measured bus RTT; "unknown" when nothing was measured. */
  connectionQuality: "unknown" | "excellent" | "good" | "poor" | "critical"
}

export interface Frame {
  id: string
  title: string
  messages: Message[]
  metadata: FrameMetadata
  position: { x: number; y: number }
  size: { width: number; height: number }
  isActive: boolean
  isMinimized: boolean
  /** Display mode for this frame's messages (RAW = source-preserving, FILTERED = processor pipeline). */
  inputMode: DisplayMode
  /** Optional PII masking in FILTERED display only. Default off. */
  piiMask?: boolean
  theme: FrameTheme
  /** Preferred S3v3n panel seat (local-first). Wired from frame templates. */
  preferSeat?: string
  /** Template id if created from a FrameTemplate. */
  templateId?: string
  /** When true, SEND is blocked (system ack only). Toggle via Mute / Reveal. */
  isMuted?: boolean
  /** Source frame id when this frame is a Mirror copy. */
  mirrorSourceId?: string
  /** Source frame id when this frame is a Fork (branch relationship, persisted in IndexedDB `branches`). */
  forkSourceId?: string
}

export interface FrameTheme {
  name: string
  primary: string
  background: string
  messageUser: string
  messageAI: string
  toolbar: string
  metadata: string
}

export interface BridgePayload {
  frameId: string
  action: "send" | "mirror" | "fork" | "sync"
  data: any
  timestamp: IsoTimestamp
  signature?: string
}
