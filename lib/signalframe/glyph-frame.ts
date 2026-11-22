/**
 * SignalFrame ⇄ GlyphSnap / image SIGIL2VEC bridge (pure helpers).
 * The heavy lifting is the existing GlyphSnap identify path (server-side raster → SIGIL2VEC
 * image embedding + classifier from a SHA-verified SYMTRAIN pack). This module only:
 *   - sanitizes the engine result for the browser (no server paths),
 *   - renders an honest frame message (pack, data source, probabilities, or the real failure).
 * HOLD_VYRNA_UNSYNC · lattice_sync: false.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type GlyphTop = { label: string; prob: number }
export type GlyphNeighbor = { id?: string; label?: string; similarity?: number }

export type GlyphIdentifyPublic =
  | {
      ok: true
      badge: string | null
      model: string | null
      runId: string | null
      datasetSource: string | null
      glyphs: string[]
      headline: { testAccuracy?: number; valAccuracy?: number; chance?: number } | null
      embeddingDims: number | null
      top: GlyphTop[]
      neighbors: GlyphNeighbor[]
      neighborsNote: string | null
      packChoice: string | null
    }
  | { ok: false; error: string; detail: string | null }

const PATH_RE = /(?:\/[\w.\-]+){2,}/g

function scrub(s: unknown, max = 200): string | null {
  if (typeof s !== "string" || !s) return null
  return s.replace(PATH_RE, "<path>").slice(0, max)
}
function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined
}

/** Strip absolute paths / stderr from an identify result before it leaves the server. */
export function sanitizeIdentify(raw: Record<string, any> | null | undefined): GlyphIdentifyPublic {
  if (!raw || raw.ok !== true) {
    return { ok: false, error: typeof raw?.error === "string" ? raw.error.slice(0, 64) : "identify_failed", detail: scrub(raw?.detail) }
  }
  const pack = (raw.pack && typeof raw.pack === "object" ? raw.pack : {}) as Record<string, any>
  const top: GlyphTop[] = (Array.isArray(raw.top) ? raw.top : [])
    .filter((t: any) => t && typeof t.label === "string" && num(t.prob) !== undefined)
    .slice(0, 5)
    .map((t: any) => ({ label: String(t.label).slice(0, 16), prob: Number(t.prob) }))
  const neighbors: GlyphNeighbor[] = (Array.isArray(raw.neighbors) ? raw.neighbors : []).slice(0, 5).map((n: any) => ({
    id: typeof n?.id === "string" ? n.id.slice(0, 64) : undefined,
    label: typeof n?.label === "string" ? n.label.slice(0, 16) : undefined,
    similarity: num(n?.similarity ?? n?.sim ?? n?.cosine),
  }))
  const h = pack.headline && typeof pack.headline === "object" ? pack.headline : null
  return {
    ok: true,
    badge: typeof raw.badge === "string" ? raw.badge.slice(0, 40) : null,
    model: typeof pack.model === "string" ? pack.model.slice(0, 64) : null,
    runId: typeof pack.runId === "string" ? pack.runId.slice(0, 64) : null,
    datasetSource: typeof pack.datasetSource === "string" ? pack.datasetSource.slice(0, 64) : null,
    glyphs: Array.isArray(pack.glyphs) ? pack.glyphs.filter((g: unknown) => typeof g === "string").slice(0, 64) : [],
    headline: h ? { testAccuracy: num(h.testAccuracy), valAccuracy: num(h.valAccuracy), chance: num(h.chance) } : null,
    embeddingDims: num(raw.embeddingDims) ?? null,
    top,
    neighbors,
    neighborsNote: scrub(raw.neighborsNote),
    packChoice: typeof raw.packChoice === "string" ? raw.packChoice.slice(0, 40) : null,
  }
}

const pct = (p: number) => `${(p * 100).toFixed(1)}%`

/** Honest frame text for an identify result. Never claims a match the model did not produce. */
export function glyphResultContent(r: GlyphIdentifyPublic, query: { strokes: number; points: number; sha256?: string | null }): string {
  const q = `query · ${query.strokes} stroke${query.strokes === 1 ? "" : "s"} · ${query.points} pts${query.sha256 ? ` · png64 sha256 \`${query.sha256.slice(0, 12)}\`` : ""}`
  if (!r.ok) {
    return `**GLYPHSNAP · SIGIL2VEC-IMAGE — not identified** · ${r.error}${r.detail ? ` · ${r.detail}` : ""}\n${q}\nNo label assigned. lattice_sync: false`
  }
  const lines = [
    `**GLYPHSNAP · SIGIL2VEC-IMAGE** · ${r.badge ?? "UNLABELED_PACK"}`,
    r.top.length ? `top: ${r.top.map((t) => `${t.label} ${pct(t.prob)}`).join(" · ")}` : "top: (model returned no classes)",
    `pack: ${r.model ?? "?"} · run \`${r.runId ?? "?"}\` · data: ${r.datasetSource ?? "?"} · choice: ${r.packChoice ?? "?"}`,
  ]
  if (r.headline?.testAccuracy !== undefined) {
    lines.push(`pack test acc ${pct(r.headline.testAccuracy)}${r.headline.chance !== undefined ? ` (chance ${pct(r.headline.chance)})` : ""} — measured on its own test split, not on this drawing`)
  }
  if (r.embeddingDims) lines.push(`embedding: ${r.embeddingDims}-d`)
  lines.push(
    r.neighbors.length
      ? `nearest captures: ${r.neighbors.map((n) => `${n.label ?? "?"}${n.similarity !== undefined ? ` ${n.similarity.toFixed(3)}` : ""}`).join(" · ")}`
      : `nearest captures: none${r.neighborsNote ? ` (${r.neighborsNote})` : ""}`,
  )
  lines.push(q, "lattice_sync: false · HOLD_VYRNA_UNSYNC")
  return lines.join("\n")
}
