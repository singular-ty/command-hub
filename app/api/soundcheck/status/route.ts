import { NextResponse } from "next/server"

import { requireHubAuth } from "@/lib/security/api-auth"
import { enginesPath, g18Path } from "@/lib/paths/data-roots"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * SoundCheck commercial wedge — honest STUB status.
 * No runtime detector; product path only until separately scoped.
 * HOLD_VYRNA_UNSYNC · lattice_sync always false · no secrets.
 */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "soundcheck/status:GET" })
  if (authDenied) return authDenied
  return NextResponse.json({
    ok: true,
    product: "SoundCheck",
    codename: "SHDL",
    status: "STUB",
    runtime: false,
    note:
      "Commercial product wedge for Singular/ty Defense Solutions. Not a termux_engine / hub runtime dependency. Design & docs only until scoped.",
    capability_summary:
      "Planned: harmonic / AI voice-clone detection surface (product framing). No live detector wired in this hub.",
    holds: {
      HOLD_VYRNA_UNSYNC: true,
      lattice_sync: false,
    },
    docs: [
      {
        label: "BOOST_IDEAS § SoundCheck product path",
        path: enginesPath("termux_engine/BOOST_IDEAS.md"),
      },
      {
        label: "FREQUENCY_TECH · SoundCheck brand note",
        path: "/workspace/deliverables/heimdall-learn-upload/FREQUENCY_TECH.md",
      },
      {
        label: "BUSINESS_ORIGIN_BRIEF · tech seed only (offline)",
        path: g18Path("vercel-v0", "projects/v0-user-interface/latest/BUSINESS_ORIGIN_BRIEF.md"),
      },
      {
        label: "PRIVACY_FORTRESS hub doc",
        path: "docs/PRIVACY_FORTRESS.md",
        hubRoute: "/privacy",
      },
      {
        label: "MESH_EFFICIENCY hub doc",
        path: "docs/MESH_EFFICIENCY.md",
        hubRoute: "/mesh",
      },
    ],
    tech_hooks: [
      { id: "privacy-fortress", href: "/privacy", label: "Privacy Fortress" },
      { id: "mesh", href: "/mesh", label: "GPU / provider mesh" },
      { id: "venice", href: "/venice", label: "Venice (bayed overnight)" },
      { id: "reclaim", href: "/reclaim", label: "Reclaim · Eye of Truth / Heimdallr" },
    ],
    engines_root: enginesPath(),
    checkedAt: new Date().toISOString(),
  })
}
