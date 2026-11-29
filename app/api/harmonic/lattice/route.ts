export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getHarmonicGateway, isAddinEnabled, latticeGrid, signalSpectrum, signalWindow } from "@/lib/harmonic"

/**
 * GET /api/harmonic/lattice?limit=200 — 7×7 lattice (spiral type × seven signals) over the newest spiral-memory nodes,
 * per-signal DFT over the last HR_SIGNAL_WINDOW nodes, and the node list for the heatmap / vibration graph.
 * All values computed from stored nodes. Hub token required. Designed by Christian Wilford (s3v3n),
 * Founder, Singular/ty Defense Solutions, LLC.
 */
export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "harmonic", requireInSecureMode: true })
  if (denied) return denied
  if (!isAddinEnabled("harmonic-lattice")) return NextResponse.json({ ok: false, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false, error: "addin_disabled", addin: "harmonic-lattice" }, { status: 409 })
  const limit = Math.max(1, Math.min(Number(new URL(req.url).searchParams.get("limit")) || 200, 2000))
  const entries = getHarmonicGateway().memory.list({ limit }).filter((e) => e.lattice)
  const coords = entries.map((e) => e.lattice!)
  return NextResponse.json({
    ok: true,
    hold: "HOLD_VYRNA_UNSYNC",
    lattice_sync: false,
    enabled: process.env.HR_LATTICE_ENABLED !== "0",
    grid: latticeGrid(coords),
    spectrum: signalSpectrum(coords, signalWindow()),
    nodes: entries.map((e) => ({ id: e.id, atMs: e.atMs, role: e.role, logoform: e.logoform, spiral: e.lattice!.spiral, confidence: e.lattice!.confidence, signals7: e.lattice!.signals7 })),
    labels: { signals: "lexicon heuristics — not validated", spiral: "rule-based classifier", note: "lattice cells are computed means, not truth" },
  })
}
