export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * GET /api/models — catalog from lib/models/registry.json merged with a live Ollama /api/tags probe.
 * Unreachable Ollama yields installed "unknown" and ollama.error. Never reports a model installed
 * without an exact tag match. Hub token required (fail closed). The companion page is a separate consumer.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { NextResponse } from "next/server"
import { getInstalledStatus } from "@/lib/models/registry"
import { requireHubAuth } from "@/lib/security/api-auth"

const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "models:GET" })
  if (denied) return denied
  try {
    const { ollama, models } = await getInstalledStatus()
    const recommended = models.find((m) => m.recommended) ?? null
    return NextResponse.json({
      ok: true,
      ...H,
      models,
      ollama,
      recommended: recommended
        ? { id: recommended.id, ollamaTag: recommended.ollamaTag, pull: `ollama pull ${recommended.ollamaTag}` }
        : null,
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ ok: false, ...H, error: message.slice(0, 300) }, { status: 500 })
  }
}
