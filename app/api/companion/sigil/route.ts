export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { isHubAuthorized, requireHubAuth } from "@/lib/security/api-auth"
import { loopbackTrusted } from "@/lib/companion-ai/auth"
import { getLatestReply, getLatestSigil, latticeDistance } from "@/lib/companion-ai/sigil"
import { AnchorStoreError, anchorFromState, placeAll, readAnchors, saveAnchor } from "@/lib/companion-ai/anchors"

/**
 * Companion harmonic sigil + "Mark Star" anchors.
 * GET                       latest computed sigil state (null until the companion has replied since this process
 *                           started), the anchors (encrypted store) with their 3D constellation placement, and the
 *                           return-to-self distance from the current state to the latest anchor.
 * POST {action:"mark", name?}  persist the latest sigil state as an anchor star (atomic, AES-256-GCM).
 * Auth: same chat-level guard as POST /api/companion/ai message (hub token, or loopback-trust on the hub machine).
 * A store that cannot be decrypted returns 500 with the integrity error — never an empty list. HOLD_VYRNA_UNSYNC.
 */
function sigilGuard(req: Request, surface: string): NextResponse | null {
  if (isHubAuthorized(req)) return null
  if (loopbackTrusted(req)) return null
  return requireHubAuth(req, { surface, requireInSecureMode: true }) ?? null
}

function json(d: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...d, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false }, { status, headers: { "Cache-Control": "no-store" } })
}

function storeError(e: unknown) {
  if (e instanceof AnchorStoreError) return json({ ok: false, error: e.code, detail: e.message }, e.code === "no_state" ? 409 : 500)
  return json({ ok: false, error: "anchor_store_error" }, 500)
}

export async function GET(req: Request) {
  const denied = sigilGuard(req, "companion:sigil:GET")
  if (denied) return denied
  const latest = getLatestSigil()
  try {
    const { initialized, anchors } = readAnchors()
    const placements = placeAll(anchors)
    const last = anchors[anchors.length - 1]
    const distance = latest && last ? latticeDistance(latest.lattice.vector14, last.lattice.vector14) : null
    return json({
      ok: true,
      latest,
      store: { initialized, count: anchors.length },
      anchors: anchors.map((a, i) => ({ ...a, placement: placements[i] })),
      returnToSelf: { anchorId: last?.id ?? null, distance, formula: "(1 − cos(current vector14, anchor vector14)) / 2", note: "lattice distance; similarity is not truth" },
    })
  } catch (e) {
    return storeError(e)
  }
}

export async function POST(req: Request) {
  const denied = sigilGuard(req, "companion:sigil:POST")
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as { action?: string; name?: string } | null
  if (!body || body.action !== "mark") return json({ ok: false, error: "action must be \"mark\"" }, 400)
  const latest = getLatestSigil()
  if (!latest) return storeError(new AnchorStoreError("no_state", "no computed state yet — send the companion a message first"))
  try {
    const reply = getLatestReply()
    const res = await saveAnchor(anchorFromState(latest, reply, { name: typeof body.name === "string" ? body.name : undefined }))
    // link into the constellation's anti-drift / return-to-self model: the anchored reply becomes the known-good
    // baseline under key "companion:anchor" (lexical cosine gate; in-memory, re-set on the next Mark Star).
    let baseline: string | null = null
    if (reply) {
      try {
        const { getConstellationService } = await import("@/lib/constellation")
        getConstellationService().antiDrift.acceptBaseline("companion:anchor", reply)
        baseline = "companion:anchor"
      } catch {
        baseline = null
      }
    }
    return json({ ok: true, anchor: res.anchor, total: res.total, antiDriftBaseline: baseline })
  } catch (e) {
    return storeError(e)
  }
}
