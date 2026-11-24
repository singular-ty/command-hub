/**
 * GET /api/truth-lens/patterns — the resonance pattern board (board.json + field.json written by
 * `AXIOS // RESONANCE` / `PATTERN_BOARD`). Read-only, offline. Honest NOT_BUILT / NO_BOARD_YET states.
 * To build or move cards: POST /api/truth-lens/axios { command:"RESONANCE"|"PATTERN_BOARD", … }.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import fs from "fs"
import path from "path"
import { requireHubAuth } from "@/lib/security/api-auth"
import { BOARD_COLUMNS } from "@/lib/truth-lens/catalog"
import { availableCommands, resonanceDir, scriptsDir } from "@/lib/truth-lens/runner"

function readJson(p: string): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(p) || fs.statSync(p).size > 20_000_000) return null
    return JSON.parse(fs.readFileSync(p, "utf8"))
  } catch {
    return null
  }
}

function mediaUnder(dir: string, rel: unknown): string | null {
  if (typeof rel !== "string" || !rel || path.isAbsolute(rel) || rel.includes("..")) return null
  const abs = path.resolve(dir, rel)
  if (!abs.startsWith(path.resolve(dir) + path.sep)) return null
  try {
    return fs.statSync(abs).isFile() ? abs : null
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  const engine = fs.existsSync(path.join(scriptsDir(), "resonance.py")) && availableCommands().includes("RESONANCE")
  if (!engine) return NextResponse.json({ ok: true, status: "NOT_BUILT", note: "The resonance engine is not in this checkout.", columns: BOARD_COLUMNS })
  const dir = resonanceDir()
  const board = readJson(path.join(dir, "board.json"))
  const field = readJson(path.join(dir, "field.json"))
  if (!board) return NextResponse.json({ ok: true, status: "NO_BOARD_YET", note: "Run AXIOS // RESONANCE on a saved run to build the board.", columns: BOARD_COLUMNS, dir })
  // Drop heavy per-card provenance lists to a count; keep everything the board UI needs.
  const cols = (board.columns || {}) as Record<string, Array<Record<string, unknown>>>
  const slim: Record<string, unknown[]> = {}
  for (const c of BOARD_COLUMNS)
    slim[c] = (cols[c] || []).slice(0, 300).map((card) => {
      const { provenance, ...rest } = card
      return {
        ...rest,
        provenanceCount: Array.isArray(provenance) ? provenance.length : 0,
        // Absolute paths of the glyph PNG / tone WAV the engine rendered for this card — only when the
        // file really exists inside the resonance dir (served via /api/truth-lens/song, token-gated).
        glyph_file: mediaUnder(dir, card.glyph_rel),
        tone_file: mediaUnder(dir, card.tone_rel),
      }
    })
  const top = Array.isArray(field?.matches_above_floor) ? (field!.matches_above_floor as unknown[]).slice(0, 30) : []
  return NextResponse.json({
    ok: true,
    status: "BUILT",
    target: board.target,
    generated_at: board.generated_at,
    n_patterns: board.n_patterns,
    noise_floor: board.noise_floor,
    cross_kind_baseline: board.cross_kind_baseline,
    columns: BOARD_COLUMNS,
    board: slim,
    kinds: field?.kinds ?? null,
    clusters: field?.clusters ? Object.keys(field.clusters as object).length : null,
    top_matches: top,
    memory: field?.memory ?? null,
    note: "Scores are measured cosine similarity of structural-feature spectra vs a shuffled noise floor. Matches are HYPOTHESIS proposals, never promoted. Glyphs/tones represent the spectrum; they are not physics.",
  })
}
