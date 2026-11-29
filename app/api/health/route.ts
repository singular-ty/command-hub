export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { collectStackHealth } from "@/lib/stack-health/probe"

/**
 * GET /api/health — live probes of Ollama, the hub listen port, the companion
 * chat API, and the faster-whisper sidecar.
 *
 * @public-route Loopback stack liveness for the companion header and the container
 * healthcheck. Body is status and latency only: no tokens, transcripts, or request bodies.
 * HTTP 200 means the report was produced. `overall` carries online / degraded / offline.
 * A down dependency does not by itself fail the container healthcheck.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export async function GET() {
  try {
    const report = await collectStackHealth()
    return NextResponse.json(report)
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 200) : "health probe failed"
    return NextResponse.json({ ok: false, overall: "offline", error: message }, { status: 500 })
  }
}
