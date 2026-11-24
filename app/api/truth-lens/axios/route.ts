/**
 * POST /api/truth-lens/axios — run one AXIOS kernel §28 command through scripts/truth-lens/axios.py.
 * Body: { command, target, runDir?, live? }. Offline (--from-run) unless live:true. Fixed argv, no shell.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { InputError, buildAxiosCall, readArtifacts, runPython } from "@/lib/truth-lens/runner"

export const maxDuration = 800

export async function POST(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens", requireInSecureMode: true })
  if (denied) return denied
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "JSON body required" }, { status: 400 })
  }
  let call
  try {
    call = buildAxiosCall(body)
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 })
    throw e
  }
  const r = await runPython(call.argv, call.timeoutMs)
  const artifacts = readArtifacts(call.outDir)
  const b = body as { command: string; target: string }
  return NextResponse.json(
    {
      ok: r.ok,
      command: `AXIOS // ${b.command} :: ${String(b.target).trim()}`,
      live: call.live,
      outDir: call.outDir,
      exitCode: r.exitCode,
      timedOut: r.timedOut,
      ms: r.ms,
      stdout: r.stdout.slice(0, 60_000),
      stderr: r.ok ? "" : r.stderr,
      ...artifacts,
    },
    { status: r.ok ? 200 : 502 },
  )
}
