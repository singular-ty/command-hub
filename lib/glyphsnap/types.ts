/**
 * GlyphSnap: capture types. Shared by the page, API route, and store.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const CAPTURE_SCHEMA = "glyphsnap.capture/v1" as const

/** One sampled pen/touch point: x, y in canvas CSS pixels; t ms since stroke start; pressure 0..1 (0.5 when unknown). */
export type StrokePoint = [number, number, number, number]

export interface Stroke {
  pointerType: "pen" | "touch" | "mouse" | "unknown"
  points: StrokePoint[]
}

export interface CaptureInput {
  label: string
  canvas: { w: number; h: number }
  strokes: Stroke[]
  /** client-reported, informational only */
  device?: { pointerTypes?: string[]; dpr?: number; viewport?: { w: number; h: number } }
  sessionId?: string
}

export interface FileMeta {
  sha256: string
  bytes: number
}

export interface CaptureMeta {
  schema: typeof CAPTURE_SCHEMA
  id: string
  label: string
  createdAt: string
  source: "draw"
  sessionId: string | null
  canvas: { w: number; h: number }
  strokeCount: number
  pointCount: number
  durationMs: number
  pointerTypes: string[]
  device: { dpr: number | null; viewport: { w: number; h: number } | null }
  render: { renderer: string; ink: "255-on-0"; sizes: [32, 64] }
  files: { strokes: FileMeta; png32: FileMeta; png64: FileMeta }
  credit: string
}

export interface CaptureSummary {
  id: string
  label: string
  createdAt: string
  strokeCount: number
  pointCount: number
  png64Sha256: string
  /** data:image/png;base64 thumbnail of the stored 64x64 render (real stored bytes) */
  thumb?: string
  verified: boolean
}

export type TrainJobStatus = "awaiting_approval" | "running" | "complete" | "failed" | "rejected"

export interface TrainJob {
  id: string
  status: TrainJobStatus
  createdAt: number
  approvedAt: number | null
  finishedAt: number | null
  datasetSha256: string
  labels: string[]
  perClassCounts: Record<string, number>
  minPerClass: number
  lessonPackPath: string
  packDir: string | null
  runId: string | null
  result: Record<string, unknown> | null
  error: string | null
  logPath: string | null
  fabricArtifactIds: string[]
}
