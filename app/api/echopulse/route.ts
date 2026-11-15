export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { analyzeArtifact, listEvents, publishEvents } from "@/lib/echopulse"
import { recordArtifact } from "@/lib/compute-fabric/artifacts"
import { echoPulseToKeplerDataset } from "@/lib/kepler-engine/kepler-format"

/**
 * EchoPulse API.
 * GET  ?action=events            — stored EchoPulse events (newest last)
 * GET  ?action=kepler            — located events as a Kepler dataset
 * POST multipart: file, [sigmfMeta], [source], [metricColumns=a,b], [logYear]
 *      → original stored as a hashed artifact → analysis → events published on WhisperMesh
 * Live SDR capture is not exposed here (needs SoapySDR hardware); see docs/ECHOPULSE.md.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

const MAX_BYTES = 64 * 1024 * 1024

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "echopulse:read" })
  if (denied) return denied
  const action = new URL(req.url).searchParams.get("action") || "events"
  const events = listEvents(500)
  if (action === "kepler") return NextResponse.json({ ok: true, dataset: echoPulseToKeplerDataset(events) })
  return NextResponse.json({ ok: true, events, count: events.length })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "echopulse:analyze", requireInSecureMode: true })
  if (denied) return denied
  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  if (!form || !(file instanceof File)) return NextResponse.json({ ok: false, error: "multipart field 'file' is required" }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, error: `file larger than ${MAX_BYTES} bytes` }, { status: 413 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const meta = form.get("sigmfMeta")
  const sigmfMeta = meta instanceof File ? await meta.text() : typeof meta === "string" && meta ? meta : undefined
  const metricColumns = String(form.get("metricColumns") || "").split(",").map((s) => s.trim()).filter(Boolean)
  const logYear = Number(form.get("logYear")) || undefined
  try {
    const art = recordArtifact({ content: bytes, mime: file.type || "application/octet-stream", sourceNodeId: "local", label: `echopulse:${file.name}` })
    const result = analyzeArtifact({
      bytes,
      filename: file.name,
      source: String(form.get("source") || "operator-upload"),
      artifactId: art.id,
      sigmfMeta,
      metricColumns: metricColumns.length ? metricColumns : undefined,
      logYear,
    })
    const published = await publishEvents(result.events)
    return NextResponse.json({ ok: true, artifact: { id: art.id, sha256: art.sha256 }, result, published })
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 422 })
  }
}
