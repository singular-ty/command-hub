/**
 * GlyphSnap identify: render a new drawing server-side, then embed + classify it
 * through SIGIL2VEC (singular-ty-engines symtrain/python/identify.py), which only
 * uses a trained pack whose SHA-256 manifest verifies. Prefers the newest pack
 * trained on the operator's captures; otherwise SIGIL2VEC's own lookup (e.g. the
 * committed procedural-glyph pack). The response says which pack and data source.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { resolveEngines, runPython, type EnginesInfo } from "./engines"
import { renderStrokesPng } from "./raster"
import { glyphSnapDir, validateCaptureInput, DEFAULT_LABELS } from "./store"
import { latestCapturePackDir } from "./train-jobs"

export async function identifyDrawing(raw: unknown, engines: EnginesInfo = resolveEngines()): Promise<Record<string, any>> {
  // identify needs no label; validate strokes with a placeholder label from the default set
  const input = validateCaptureInput({ ...(raw as object), label: DEFAULT_LABELS[0] })
  if (!engines.found || !engines.identifyScript) {
    return { ok: false, error: "engines_not_found", detail: "set SYMTRAIN_ENGINES_DIR to a singular-ty-engines checkout", candidates: engines.candidates }
  }
  const tmp = mkdtempSync(path.join(tmpdir(), "glyphsnap-id-"))
  try {
    const img = path.join(tmp, "query64.png")
    writeFileSync(img, renderStrokesPng(input.strokes, 64))
    const pack = latestCapturePackDir()
    const args = [engines.identifyScript, "--image", img, "--captures-dir", glyphSnapDir()]
    if (pack) args.push("--pack", pack)
    const r = await runPython(engines.python, args, { timeoutMs: 120_000 })
    if (!r.json) return { ok: false, error: "identify_failed", detail: r.stderr.slice(-400) }
    return { ...r.json, packChoice: pack ? "glyphsnap_captures" : "sigil2vec_default_lookup" }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
