/**
 * GET /api/truth-lens/song?file=<abs path> — stream a case-song WAV or glyph PNG written by
 * `AXIOS // SONG` (or OSINT_RECON's song/ artifact). Hub token, fail closed; .wav/.png only, contained to
 * the Truth Lens data roots. To build songs: POST /api/truth-lens/axios { command:"SONG", target, runDir, phase? }.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import fs from "fs"
import { requireHubAuth } from "@/lib/security/api-auth"
import { InputError, resolveMediaFile } from "@/lib/truth-lens/runner"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  try {
    const m = resolveMediaFile(req.nextUrl.searchParams.get("file"))
    const body = fs.readFileSync(m.file)
    return new NextResponse(body, {
      status: 200,
      headers: { "Content-Type": m.contentType, "Content-Length": String(m.size), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    })
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 })
    throw e
  }
}
