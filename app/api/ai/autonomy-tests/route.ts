export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listAutonomySuites, readRuns, runAutonomySuites } from "@/lib/testing/autonomy-runs"

/**
 * GET  /api/ai/autonomy-tests — suites available + stored real runs (newest first)
 * POST /api/ai/autonomy-tests {files?: string[]} — run vitest on those suites now
 *      (files must be in the autonomy suite list; requires hub auth in secure mode).
 */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "ai:autonomy-tests" })
  if (denied) return denied
  return NextResponse.json({ ok: true, suites: listAutonomySuites(), runs: readRuns() })
}

export async function POST(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "ai:autonomy-tests:run", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as { files?: unknown }
  const files = Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string") : undefined
  const run = await runAutonomySuites(files)
  return NextResponse.json({ ok: !run.error, run }, { status: run.error ? 409 : 200 })
}
