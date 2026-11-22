export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { createHash } from "node:crypto"
import { NextResponse } from "next/server"
import { busStatus, guardSignalFrame, isPlainObject, MAX_BODY_BYTES, readJsonBody, rejectUnknownKeys, sfError } from "@/lib/signalframe/api-guard"
import { identifyDrawing } from "@/lib/glyphsnap/identify"
import { renderStrokesPng } from "@/lib/glyphsnap/raster"
import { CaptureValidationError, DEFAULT_LABELS, validateCaptureInput } from "@/lib/glyphsnap/store"
import { sanitizeIdentify } from "@/lib/signalframe/glyph-frame"

/**
 * SignalFrame glyph identify — draw in a frame, identify through GlyphSnap → SIGIL2VEC image.
 * POST { canvas:{w,h}, strokes:[{pointerType, points:[[x,y,t,p],…]}] }
 * Gated by lib/signalframe/api-guard (operator session/token or explicit local-dev bus).
 * Does NOT store the drawing (use /glyphsnap to build the dataset). No server paths returned.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false.
 */
const SURFACE = "signalframe.glyph"

export async function POST(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: true, rate: "glyph.post" })
  if (!g.ok) return g.response
  const body = await readJsonBody(req, MAX_BODY_BYTES.glyph, SURFACE)
  if (!body.ok) return body.response
  if (!isPlainObject(body.value)) return sfError(400, "invalid_schema", "JSON object required.", SURFACE)
  const unknown = rejectUnknownKeys(body.value, ["canvas", "strokes"])
  if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
  let input
  try {
    input = validateCaptureInput({ ...body.value, label: DEFAULT_LABELS[0] })
  } catch (e) {
    const msg = e instanceof CaptureValidationError ? e.message : "invalid strokes"
    return sfError(400, "invalid_schema", msg.slice(0, 160), SURFACE)
  }
  const points = input.strokes.reduce((n, s) => n + s.points.length, 0)
  const sha256 = createHash("sha256").update(renderStrokesPng(input.strokes, 64)).digest("hex")
  const raw = await identifyDrawing({ canvas: input.canvas, strokes: input.strokes })
  const identify = sanitizeIdentify(raw)
  return NextResponse.json(
    {
      ok: true,
      bus: busStatus(),
      query: { strokes: input.strokes.length, points, png64Sha256: sha256, stored: false },
      identify,
      lattice_sync: false,
      hold: "HOLD_VYRNA_UNSYNC",
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}
