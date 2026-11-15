/**
 * brain-hemisphere (TypeScript port) — shared types.
 * Behaviourally aligned with the Kotlin canonical engine in
 * singularity-defense/singular-ty-engines/brain-hemisphere (ty.brain.*).
 *
 * Engineering metaphor: "hemispheres", "pulse", "Hz" are scheduling labels,
 * NOT cognition or medical claims. HOLD_VYRNA_UNSYNC · lattice_sync: false.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

/** Path badge: symbolic pool hit vs tokenized model fallback. */
export type PathBadge = "SYMBOLIC_FAST" | "TOKEN_FALLBACK"

/** Task-mode labels only — not medical/chakra healing claims. */
export const TASK_MODES = ["FOCUS", "BUILD", "EMPATHY", "DEFENSE", "CREATIVE", "COMMS", "CROWN", "TRIAGE", "PATCH"] as const
export type TaskModeLabel = (typeof TASK_MODES)[number]

export const TASK_KINDS = ["OO_TASK", "PATCH", "TRIAGE", "SYMBOL_STORE", "SYMBOL_RECALL", "PULSE", "SCHEDULE"] as const
export type TaskKind = (typeof TASK_KINDS)[number]

export type TaskObject = {
  id: string
  kind: string
  title: string
  payload: Record<string, string>
  taskClass: string
  lane: string
  priority: number
  parentId: string | null
  createdAtMs: number
}

/** Where a pool entry came from. */
export type SymbolSource = "symbolic" | "operator" | "model"

export type SymbolGlyph = {
  id: string
  glyph: string
  lesson: string
  lane: string
  hz: number
  mode: string
  tags: string[]
  resonance: number
  createdAtMs: number
  // ---- learning / provenance extensions (Kotlin: same field names) ----
  /** Normalised question text this entry answers (used for meaning-based matching). */
  query?: string
  /** Stored answer text returned on a SYMBOLIC_FAST hit. */
  answer?: string
  source?: SymbolSource
  /** Provider/model that produced the answer when source=model. */
  provider?: string | null
  model?: string | null
  /** 0..1 — model answers start unverified (default 0.6); operator confirm → 1.0. */
  confidence?: number
  verified?: boolean
  hits?: number
  lastHitAtMs?: number | null
  /** Optional model-embedding vectors keyed by embedder id (local vectors are recomputed). */
  vectors?: Record<string, number[]>
  /** Pool bucket task class (Kotlin putForTask). */
  taskClass?: string
  /** Which tier the entry lives in: Kotlin glyph buckets or learned answers. */
  tier?: "glyph" | "learned"
}

export type SigmaLaneState = {
  id: string
  mode: string
  band: string
  hz: number
  description: string
  drift: number
}

export type PulseSnapshot = {
  phase: number
  constructive: boolean
  phiBackoffMs: number
  fibShard: number
  tick: number
}

export type NoiseSample = { pink: number; brown: number }

export type BusEvent =
  | { type: "TaskPosted"; task: TaskObject }
  | { type: "TaskDone"; taskId: string; result: string; badge: PathBadge }
  | { type: "SymbolStored"; symbol: SymbolGlyph }
  | { type: "Resonance"; lane: string; phase: number; constructive: boolean }
  | { type: "DriftRetune"; lane: string; fromHz: number; toHz: number }
  | { type: "PulseTick"; tick: number; dtMs: number; phase: number }
  | { type: "ScheduleDecision"; lead: string; lane: string; badge: PathBadge; reason: string; match?: MatchKind; similarity?: number }
  | { type: "ModelFallback"; ok: boolean; provider: string | null; model: string | null; latencyMs: number; error?: string }
  | { type: "WriteBack"; symbolId: string; source: SymbolSource; confidence: number }

export type TimedBusEvent = BusEvent & { atMs: number; seq: number }

export type MatchKind = "exact_key" | "lane_mode" | "exact_query" | "semantic" | "none"

export type BrainRequest = {
  action?: string
  task?: Partial<TaskObject>
  symbol?: Partial<SymbolGlyph>
  lane?: string
  glyph?: string
  hz?: number
  mode?: string
  taskClass?: string
  query?: string
  /** ask: skip the pool and force the model path. */
  forceModel?: boolean
  /** ask: disable write-back for this request. */
  noLearn?: boolean
  id?: string
}

export type AskState = "symbolic_hit" | "model_answer" | "model_unavailable" | "model_error"

export type BrainResponse = {
  ok: boolean
  action: string
  badge?: PathBadge | null
  lead?: string | null
  lane?: string | null
  result?: string | null
  task?: TaskObject | null
  symbol?: SymbolGlyph | null
  symbols?: SymbolGlyph[]
  pulse?: PulseSnapshot | null
  noise?: NoiseSample | null
  poolHit?: boolean | null
  // ask extensions
  state?: AskState
  answer?: string | null
  match?: MatchKind
  similarity?: number | null
  confidence?: number | null
  embedder?: string | null
  provider?: string | null
  model?: string | null
  latencyMs?: number
  learned?: boolean
  hold: typeof HOLD
  lattice_sync: false
  error?: string | null
  engine: "ts-port"
}
