export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { isHubAuthorized, requireHubAuth } from "@/lib/security/api-auth"
import { loopbackTrusted } from "@/lib/companion-ai/auth"
import { getDriftReference, getLatestReply, getLatestSigil, getRecallInjection, latticeDistance, setDriftReference, setRecallInjection, sigilIntegrityError, sigilRestoredLanes } from "@/lib/companion-ai/sigil"
import { AnchorStoreError, anchorFromState, placeAll, readAnchors, saveAnchor } from "@/lib/companion-ai/anchors"

/**
 * Companion harmonic sigil + "Mark Star" anchors + star recall.
 * GET    latest computed sigil state (persisted encrypted, restored on boot), anchors with 3D placement, the active
 *        anti-drift reference and the measured lattice distance from the current state to it, and the active recall.
 * POST {action:"mark", name?}             persist the latest state as a star; it becomes the drift reference
 * POST {action:"recall", id}              inject that star's snapshot into the companion context for the next turns
 * POST {action:"recall_clear"}            stop injecting
 * POST {action:"set_reference", id}       make that star the anti-drift reference
 * Auth: same chat-level guard as companion messages. Unreadable encrypted state → 423 with the reason, never empty.
 * HOLD_VYRNA_UNSYNC (UI: Sync Hold).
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
  if (e instanceof AnchorStoreError) return json({ ok: false, error: e.code, detail: e.message }, e.code === "no_state" ? 409 : 423)
  return json({ ok: false, error: "anchor_store_error" }, 500)
}

function locked() {
  const ie = sigilIntegrityError()
  return ie ? json({ ok: false, error: "sigil_state_integrity", detail: `Header state is locked (nothing overwritten): ${ie}` }, 423) : null
}

export async function GET(req: Request) {
  const denied = sigilGuard(req, "companion:sigil:GET")
  if (denied) return denied
  const l = locked()
  if (l) return l
  const latest = getLatestSigil()
  try {
    const { initialized, anchors } = readAnchors()
    const placements = placeAll(anchors)
    const ref = getDriftReference()
    const distance = latest && ref ? latticeDistance(latest.lattice.vector14, ref.vector14) : null
    return json({
      ok: true,
      latest,
      restoredLanes: sigilRestoredLanes(),
      store: { initialized, count: anchors.length },
      anchors: anchors.map((a, i) => ({ ...a, placement: placements[i] })),
      recall: getRecallInjection(),
      returnToSelf: { anchorId: ref?.anchorId ?? null, source: ref?.source ?? null, baselineKey: ref?.baselineKey ?? null, distance, formula: "(1 − cos(current vector14, reference vector14)) / 2", note: "lattice distance; similarity is not truth" },
    })
  } catch (e) {
    return storeError(e)
  }
}

export async function POST(req: Request) {
  const denied = sigilGuard(req, "companion:sigil:POST")
  if (denied) return denied
  const l = locked()
  if (l) return l
  const body = (await req.json().catch(() => null)) as { action?: string; name?: string; id?: string } | null
  const action = body?.action
  try {
    if (action === "mark") {
      const latest = getLatestSigil()
      if (!latest) return storeError(new AnchorStoreError("no_state", "no computed state yet — send the companion a message first"))
      const reply = getLatestReply()
      const res = await saveAnchor(anchorFromState(latest, reply, { name: typeof body?.name === "string" ? body.name : undefined }))
      // the anchored reply becomes the anti-drift known-good baseline "companion:anchor" (persisted encrypted, re-registered on boot)
      const p = setDriftReference({ anchorId: res.anchor.id, vector14: res.anchor.lattice.vector14, setAt: Date.now(), baselineKey: reply ? "companion:anchor" : null, baselineText: reply, source: "mark" })
      return json({ ok: true, anchor: res.anchor, total: res.total, antiDriftBaseline: reply ? "companion:anchor" : null, persisted: p.ok })
    }
    if (action === "recall" || action === "set_reference") {
      const a = readAnchors().anchors.find((x) => x.id === body?.id)
      if (!a) return json({ ok: false, error: "unknown star" }, 404)
      if (action === "recall") {
        const r = { anchorId: a.id, name: a.name, glyphs: a.glyphs, lane: a.lane?.id ?? null, cell: a.lattice.cell ? `${a.lattice.cell.spiral} × ${a.lattice.cell.signal}` : null, affect: a.affect?.state ?? null, memories: a.spiral.recall.map((m) => m.logoform), setAt: Date.now() }
        const p = setRecallInjection(r)
        return json({ ok: p.ok, recall: r, error: p.error })
      }
      // star references carry the lattice vector only (stars store the reply hash, not its text)
      const p = setDriftReference({ anchorId: a.id, vector14: a.lattice.vector14, setAt: Date.now(), baselineKey: null, baselineText: null, source: "star" })
      return json({ ok: p.ok, reference: { anchorId: a.id, source: "star" }, error: p.error })
    }
    if (action === "recall_clear") {
      const p = setRecallInjection(null)
      return json({ ok: p.ok, recall: null, error: p.error })
    }
    return json({ ok: false, error: "action must be mark | recall | recall_clear | set_reference" }, 400)
  } catch (e) {
    return storeError(e)
  }
}
