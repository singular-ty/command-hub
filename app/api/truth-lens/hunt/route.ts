/**
 * POST /api/truth-lens/hunt — run the S3v3n Method §32 hunt loop (hunt.py). Always live; requires live:true.
 * Body: { target, live:true, iterations?(1–4), absence?, deeper? }. Polite: robots, budgets, blocks logged as data.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { InputError, buildHuntCall, readArtifacts, runPython } from "@/lib/truth-lens/runner"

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
    call = buildHuntCall(body)
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 })
    throw e
  }
  const r = await runPython(call.argv, call.timeoutMs)
  const { json, markdown } = readArtifacts(call.outDir)
  return NextResponse.json(
    {
      ok: r.ok,
      runDir: call.outDir,
      exitCode: r.exitCode,
      timedOut: r.timedOut,
      ms: r.ms,
      report: markdown["report.md"] ?? null,
      negativeSpace: json["negative_space.json"] ?? null,
      stdout: r.stdout.slice(-20_000),
      stderr: r.ok ? "" : r.stderr,
    },
    { status: r.ok ? 200 : 502 },
  )
}
