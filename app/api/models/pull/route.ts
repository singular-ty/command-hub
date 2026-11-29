export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * POST /api/models/pull — confirm, then pull one registry tag through Ollama.
 * The tag is JSON, never a shell argument. Hub token required.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { NextResponse } from "next/server"
import { pullRegisteredModel } from "@/lib/compute-fabric/pull"
import { requireHubAuth } from "@/lib/security/api-auth"

const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "models:pull", requireInSecureMode: true })
  if (denied) return denied
  let body: { tag?: unknown; confirm?: unknown } = {}
  try {
    body = (await req.json()) as { tag?: unknown; confirm?: unknown }
  } catch {
    return NextResponse.json({ ok: false, ...H, error: "JSON body required" }, { status: 400 })
  }
  const tag = typeof body.tag === "string" ? body.tag.trim() : ""
  if (!tag) return NextResponse.json({ ok: false, ...H, error: "tag required" }, { status: 400 })
  const wantStream = (req.headers.get("accept") || "").includes("application/x-ndjson")
  if (wantStream) {
    const enc = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        const send = (obj: Record<string, unknown>) => controller.enqueue(enc.encode(`${JSON.stringify(obj)}\n`))
        try {
          const result = await pullRegisteredModel({
            tag,
            confirm: body.confirm === true,
            signal: req.signal,
            onProgress: (p) => send({ type: "progress", ...p }),
          })
          send({ type: result.ok ? "done" : "error", ...result })
        } catch (err) {
          send({ type: "error", ok: false, error: err instanceof Error ? err.message.slice(0, 240) : "pull failed" })
        } finally {
          controller.close()
        }
      },
    })
    return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-hold": H.hold } })
  }
  const result = await pullRegisteredModel({ tag, confirm: body.confirm === true, signal: req.signal })
  const status = result.status
  return NextResponse.json({ ...H, ...result }, { status: status >= 400 ? status : 200 })
}
