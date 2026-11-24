/** GET /api/truth-lens/status — module inventory with honest maturity labels, kernel integrity, paths. Read-only. */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import fs from "fs"
import path from "path"
import { requireHubAuth } from "@/lib/security/api-auth"
import { AXIOS_COMMANDS, TRUTH_LENS_MODULES } from "@/lib/truth-lens/catalog"
import { kernelStatus } from "@/lib/truth-lens/kernel"
import { availableCommands, dataRoot, memoryFile, pythonBin, resonanceDir, scriptsDir } from "@/lib/truth-lens/runner"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  const dir = scriptsDir()
  const modules = TRUTH_LENS_MODULES.map((m) => {
    const present = m.files.map((f) => ({ file: f, present: fs.existsSync(path.join(dir, f)) }))
    // A module whose files are missing from this checkout is reported NOT_BUILT, whatever the catalog says.
    const maturity = present.every((p) => p.present) ? m.maturity : "NOT_BUILT"
    return { ...m, maturity, present }
  })
  return NextResponse.json({
    ok: true,
    module: "truth-lens",
    credit: "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.",
    commands: AXIOS_COMMANDS,
    availableCommands: availableCommands(),
    modules,
    kernel: kernelStatus(),
    paths: { scripts: dir, data: dataRoot(), memory: memoryFile(), resonance: resonanceDir(), python: pythonBin() },
    policy: {
      defaultMode: "offline (render from a saved run)",
      live: "Only when the operator ticks Live. Polite: robots.txt, budgets, blocks logged as data, no identity swapping after a block.",
      uaOption: "ENGAGEMENT_ONLY UA/client-hint option: off by default, 3-stage ladder (env flag → active in-window hub scope naming the target → attestation). The hub only checks the gate (/api/truth-lens/engagement); its own research path never uses it.",
    },
    lattice_sync: false,
  })
}
