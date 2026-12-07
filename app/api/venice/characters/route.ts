export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import {
  HOLD,
  CHARACTERS_DIR,
  listCharacterPacks,
  readPackDigest,
  createEmptyPack,
  searchCharacterPacks,
} from "@/lib/venice/characters"
import { bindingStatus, isPackBinding, queryBinding } from "@/lib/venice/bindings"
import { requireHubAuth } from "@/lib/security/api-auth"
import { enginesPath, g18Path } from "@/lib/paths/data-roots"

/**
 * GET /api/venice/characters
 *   ?q=axios — ranked search over manifest fields, aliases and digest text
 *   ?id=axios-vedic&digest=1 — open local digest markdown
 *   ?id=ghostlight&query=… — live query through the pack's binding (ghostlight-vault | operator-twin)
 *   ?live=1 — add the live binding status of bound packs to the list
 * POST /api/venice/characters
 *   { id, name?, role?, notes? } — create empty pack under data/venice-characters only
 *
 * LOCAL PACKS ONLY — no marketplace scrape · no api.venice.ai · no secrets.
 */
export async function GET(req: NextRequest) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "venice/characters:GET" })
  if (authDenied) return authDenied
  try {
    const q = req.nextUrl.searchParams.get("q") || undefined
    const id = req.nextUrl.searchParams.get("id")
    const digest = req.nextUrl.searchParams.get("digest")
    const query = req.nextUrl.searchParams.get("query")
    const live = req.nextUrl.searchParams.get("live")

    if (id && query !== null) {
      const pack = listCharacterPacks().find((p) => p.id === id)
      if (!pack) return NextResponse.json({ ok: false, error: "pack not found", hold: HOLD, lattice_sync: false }, { status: 404 })
      if (!isPackBinding(pack.binding)) {
        return NextResponse.json(
          { ok: false, error: "pack has no live data binding (digest-only pack)", pack: id, hold: HOLD, lattice_sync: false },
          { status: 400 },
        )
      }
      const result = await queryBinding(pack.binding, query)
      return NextResponse.json({ ...result, pack: id, hold: HOLD, lattice_sync: false, generatedAt: new Date().toISOString() }, { status: result.ok ? 200 : result.needs ? 503 : 400 })
    }

    if (id && (digest === "1" || digest === "true")) {
      const result = readPackDigest(id)
      if (!result.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: result.error,
            hold: HOLD,
            lattice_sync: false,
            badge: "LOCAL PACK",
          },
          { status: 404 },
        )
      }
      return NextResponse.json({
        ok: true,
        hold: HOLD,
        lattice_sync: false,
        badge: "LOCAL PACK",
        live_on_venice_cloud: false,
        pack: result.id,
        file: result.file,
        bytes: result.bytes,
        content: result.content,
        venice_pulse:
          "BAYED — paste VENICE_PULSE_SCRIPT when Operator wakes — not auto",
        generatedAt: new Date().toISOString(),
      })
    }

    // Ranked search over manifest fields, aliases and digest text (real pack data on disk).
    const results = searchCharacterPacks(q)
    const packs = results.map((r) => r.pack)
    const bindings =
      live === "1" || live === "true"
        ? Object.fromEntries(
            await Promise.all(
              packs
                .filter((p) => isPackBinding(p.binding))
                .map(async (p) => [p.id, await bindingStatus(p.binding as "ghostlight-vault" | "operator-twin")] as const),
            ),
          )
        : undefined
    return NextResponse.json({
      bindings,
      ok: true,
      hold: HOLD,
      lattice_sync: false,
      badge: "LOCAL PACK",
      live_on_venice_cloud: false,
      charactersDir: "data/venice-characters",
      charactersDirAbs: CHARACTERS_DIR,
      count: packs.length,
      packs,
      results: results.map((r) => ({
        id: r.pack.id,
        score: r.score,
        matched: r.matched,
        snippet: r.snippet,
        sourcesPresent: r.sourcesPresent,
        sourcesTotal: r.sourcesTotal,
      })),
      reclaim: "/reclaim",
      fullRecall: g18Path("venice-vault", "packs/FULL_RECALL_2026-09-24") + "/",
      venice_pulse:
        "BAYED — paste VENICE_PULSE_SCRIPT when Operator wakes — not auto",
      note: "Local character packs only. Not live on Venice.ai cloud. No marketplace scrape.",
      generatedAt: new Date().toISOString(),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 200) : "characters list failed"
    return NextResponse.json(
      {
        ok: false,
        hold: HOLD,
        lattice_sync: false,
        error: message.replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]"),
      },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "venice/characters:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  try {
    const body = (await req.json().catch(() => ({}))) as {
      id?: string
      name?: string
      role?: string
      notes?: string
    }
    if (!body.id || typeof body.id !== "string") {
      return NextResponse.json(
        {
          ok: false,
          error: "id required (slug)",
          hold: HOLD,
          lattice_sync: false,
        },
        { status: 400 },
      )
    }
    const result = createEmptyPack({
      id: body.id,
      name: typeof body.name === "string" ? body.name : undefined,
      role: typeof body.role === "string" ? body.role : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
    })
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error,
          hold: HOLD,
          lattice_sync: false,
          badge: "LOCAL PACK",
        },
        { status: result.status },
      )
    }
    return NextResponse.json(
      {
        ok: true,
        hold: HOLD,
        lattice_sync: false,
        badge: "LOCAL PACK",
        live_on_venice_cloud: false,
        pack: result.pack,
        note: "Empty local pack folder written under data/venice-characters only",
        generatedAt: new Date().toISOString(),
      },
      { status: 201 },
    )
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 200) : "create pack failed"
    return NextResponse.json(
      {
        ok: false,
        hold: HOLD,
        lattice_sync: false,
        error: message.replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]"),
      },
      { status: 500 },
    )
  }
}
