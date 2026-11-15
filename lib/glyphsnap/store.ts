/**
 * GlyphSnap dataset store — the operator's own hand-drawn captures.
 *
 * <GLYPHSNAP_DATA_DIR or local-data/glyphsnap>/
 *   captures/<id>/{meta.json, strokes.json, glyph32.png, glyph64.png}
 *   labels.json        custom labels added by the operator
 *   lesson-packs/      lesson packs written for approved training jobs
 *   packs/             trained packs produced by SYMTRAIN
 *   jobs.json          training job history
 *
 * The dataset starts empty: nothing here pre-fills sample drawings.
 * Format matches singular-ty-engines symtrain/python/symtrain_real/captures.py.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { RENDERER_ID, renderStrokesPng } from "./raster"
import { CAPTURE_SCHEMA, type CaptureInput, type CaptureMeta, type CaptureSummary, type Stroke, type StrokePoint } from "./types"

export const CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC"
/** The operator's glyph set (Greek/math glyphs used in Singular/ty system names). */
export const DEFAULT_LABELS = ["Σ", "Δ", "Ω", "Φ", "Ψ", "λ", "π", "∞", "Θ", "∇", "⊕", "∴"] as const
export const DEFAULT_MIN_PER_CLASS = 20
export const HARD_MIN_PER_CLASS = 5
const MAX_STROKES = 200
const MAX_POINTS = 20_000
const ID_RE = /^gs_[0-9a-f]{32}$/

let overrideDir: string | null = null
export function setGlyphSnapDirForTests(dir: string | null): void {
  overrideDir = dir
}

export function glyphSnapDir(env: Record<string, string | undefined> = process.env): string {
  if (overrideDir) return overrideDir
  return env.GLYPHSNAP_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "glyphsnap")
}

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex")
const capturesDir = () => path.join(glyphSnapDir(), "captures")

function ensure(dir: string) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export class CaptureValidationError extends Error {}

export function validateLabel(raw: unknown): string {
  if (typeof raw !== "string") throw new CaptureValidationError("label must be a string")
  const label = raw.normalize("NFC").trim()
  if (!label || label.length > 64) throw new CaptureValidationError("label must be 1-64 characters")
  if (/[\u0000-\u001f\u007f\t\n\r]/.test(label)) throw new CaptureValidationError("label has control characters")
  return label
}

export function listLabels(): { defaults: string[]; custom: string[]; all: string[] } {
  const file = path.join(glyphSnapDir(), "labels.json")
  let custom: string[] = []
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"))
    if (Array.isArray(parsed)) custom = parsed.filter((x) => typeof x === "string")
  } catch {
    /* no custom labels yet */
  }
  const defaults = [...DEFAULT_LABELS]
  return { defaults, custom, all: [...defaults, ...custom.filter((c) => !defaults.includes(c as never))] }
}

export function addLabel(raw: unknown): string[] {
  const label = validateLabel(raw)
  const { custom, all } = listLabels()
  if (all.includes(label)) return all
  ensure(glyphSnapDir())
  writeFileSync(path.join(glyphSnapDir(), "labels.json"), JSON.stringify([...custom, label], null, 2) + "\n")
  return listLabels().all
}

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n)
}

export function validateCaptureInput(input: unknown): CaptureInput {
  if (!input || typeof input !== "object") throw new CaptureValidationError("body required")
  const b = input as Record<string, any>
  const label = validateLabel(b.label)
  if (!listLabels().all.includes(label)) throw new CaptureValidationError(`unknown label ${label}; add it first`)
  const w = b.canvas?.w, h = b.canvas?.h
  if (!finite(w) || !finite(h) || w < 32 || h < 32 || w > 4096 || h > 4096) throw new CaptureValidationError("canvas size invalid")
  if (!Array.isArray(b.strokes) || b.strokes.length === 0) throw new CaptureValidationError("draw something first: no strokes")
  if (b.strokes.length > MAX_STROKES) throw new CaptureValidationError("too many strokes")
  let total = 0
  const strokes: Stroke[] = b.strokes.map((s: any) => {
    if (!s || !Array.isArray(s.points) || s.points.length === 0) throw new CaptureValidationError("empty stroke")
    total += s.points.length
    const points: StrokePoint[] = s.points.map((p: any) => {
      if (!Array.isArray(p) || p.length < 2 || !finite(p[0]) || !finite(p[1])) throw new CaptureValidationError("bad point")
      const [x, y] = p
      if (x < -w * 0.05 || y < -h * 0.05 || x > w * 1.05 || y > h * 1.05) throw new CaptureValidationError("point outside canvas")
      const t = finite(p[2]) ? Math.max(0, p[2]) : 0
      const pr = finite(p[3]) ? Math.min(1, Math.max(0, p[3])) : 0.5
      return [x, y, t, pr] as StrokePoint
    })
    const pt = ["pen", "touch", "mouse"].includes(s.pointerType) ? s.pointerType : "unknown"
    return { pointerType: pt, points }
  })
  if (total > MAX_POINTS) throw new CaptureValidationError("too many points")
  const xs = strokes.flatMap((s) => s.points.map((p) => p[0])), ys = strokes.flatMap((s) => s.points.map((p) => p[1]))
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  if (extent < Math.min(w, h) * 0.03) throw new CaptureValidationError("drawing too small (a dot is not a glyph)")
  const dev = b.device && typeof b.device === "object" ? b.device : {}
  return {
    label,
    canvas: { w, h },
    strokes,
    device: {
      dpr: finite(dev.dpr) ? dev.dpr : undefined,
      viewport: dev.viewport && finite(dev.viewport.w) && finite(dev.viewport.h) ? { w: dev.viewport.w, h: dev.viewport.h } : undefined,
    },
    sessionId: typeof b.sessionId === "string" && /^[\w-]{1,64}$/.test(b.sessionId) ? b.sessionId : undefined,
  }
}

export function saveCapture(raw: unknown, now = new Date()): CaptureMeta {
  const input = validateCaptureInput(raw)
  const id = `gs_${randomUUID().replace(/-/g, "")}`
  const dir = path.join(capturesDir(), id)
  ensure(dir)
  const strokesJson = Buffer.from(JSON.stringify({ canvas: input.canvas, strokes: input.strokes }))
  const png64 = renderStrokesPng(input.strokes, 64)
  const png32 = renderStrokesPng(input.strokes, 32)
  writeFileSync(path.join(dir, "strokes.json"), strokesJson)
  writeFileSync(path.join(dir, "glyph64.png"), png64)
  writeFileSync(path.join(dir, "glyph32.png"), png32)
  const times = input.strokes.flatMap((s) => s.points.map((p) => p[2]))
  const meta: CaptureMeta = {
    schema: CAPTURE_SCHEMA,
    id,
    label: input.label,
    createdAt: now.toISOString(),
    source: "draw",
    sessionId: input.sessionId ?? null,
    canvas: input.canvas,
    strokeCount: input.strokes.length,
    pointCount: input.strokes.reduce((a, s) => a + s.points.length, 0),
    durationMs: Math.round(times.length ? Math.max(...times) : 0),
    pointerTypes: [...new Set(input.strokes.map((s) => s.pointerType))],
    device: { dpr: input.device?.dpr ?? null, viewport: input.device?.viewport ?? null },
    render: { renderer: RENDERER_ID, ink: "255-on-0", sizes: [32, 64] },
    files: {
      strokes: { sha256: sha256(strokesJson), bytes: strokesJson.length },
      png32: { sha256: sha256(png32), bytes: png32.length },
      png64: { sha256: sha256(png64), bytes: png64.length },
    },
    credit: CREDIT,
  }
  writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2) + "\n")
  return meta
}

function readMeta(id: string): CaptureMeta | null {
  try {
    return JSON.parse(readFileSync(path.join(capturesDir(), id, "meta.json"), "utf8")) as CaptureMeta
  } catch {
    return null
  }
}

export function verifyCapture(meta: CaptureMeta): boolean {
  const dir = path.join(capturesDir(), meta.id)
  try {
    return (
      meta.schema === CAPTURE_SCHEMA &&
      sha256(readFileSync(path.join(dir, "glyph64.png"))) === meta.files.png64.sha256 &&
      sha256(readFileSync(path.join(dir, "glyph32.png"))) === meta.files.png32.sha256 &&
      sha256(readFileSync(path.join(dir, "strokes.json"))) === meta.files.strokes.sha256
    )
  } catch {
    return false
  }
}

export function listCaptures(opts: { thumbs?: boolean } = {}): CaptureSummary[] {
  const dir = capturesDir()
  if (!existsSync(dir)) return []
  const out: CaptureSummary[] = []
  for (const id of readdirSync(dir).sort()) {
    if (!ID_RE.test(id)) continue
    const m = readMeta(id)
    if (!m) continue
    const verified = verifyCapture(m)
    out.push({
      id: m.id,
      label: m.label,
      createdAt: m.createdAt,
      strokeCount: m.strokeCount,
      pointCount: m.pointCount,
      png64Sha256: m.files.png64.sha256,
      verified,
      thumb: opts.thumbs && verified ? `data:image/png;base64,${readFileSync(path.join(dir, id, "glyph64.png")).toString("base64")}` : undefined,
    })
  }
  return out
}

export function deleteCapture(id: unknown): boolean {
  if (typeof id !== "string" || !ID_RE.test(id)) throw new CaptureValidationError("bad capture id")
  const dir = path.join(capturesDir(), id)
  if (!existsSync(dir)) return false
  rmSync(dir, { recursive: true, force: true })
  return true
}

export function perClassCounts(caps = listCaptures()): Record<string, number> {
  const c: Record<string, number> = {}
  for (const x of caps) if (x.verified) c[x.label] = (c[x.label] ?? 0) + 1
  return Object.fromEntries(Object.entries(c).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/** Same fingerprint as engines captures.dataset_sha256: sorted by id, "id\tlabel\tpng64sha\n". */
export function datasetSha256(caps = listCaptures()): string {
  const h = createHash("sha256")
  for (const c of [...caps].filter((x) => x.verified).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    h.update(`${c.id}\t${c.label}\t${c.png64Sha256}\n`, "utf8")
  }
  return h.digest("hex")
}

export function trainingReadiness(labels: string[], minPerClass = DEFAULT_MIN_PER_CLASS) {
  const caps = listCaptures()
  const counts = perClassCounts(caps)
  const minimum = Math.max(HARD_MIN_PER_CLASS, Math.floor(minPerClass))
  const short = labels.filter((l) => (counts[l] ?? 0) < minimum).map((l) => ({ label: l, have: counts[l] ?? 0, need: minimum }))
  const unverified = caps.filter((c) => !c.verified).length
  const reasons: string[] = []
  if (labels.length < 2) reasons.push("pick at least 2 labels")
  if (short.length) reasons.push(`below ${minimum} captures: ${short.map((s) => `${s.label} ${s.have}/${s.need}`).join(", ")}`)
  if (unverified) reasons.push(`${unverified} capture(s) failed SHA-256 verification; delete or restore them`)
  return { ready: reasons.length === 0, reasons, counts, minimum, short, total: caps.length, unverified }
}
