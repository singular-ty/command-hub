export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { createHash } from "crypto"
import { persistPanelEvidence, runS3v3nPanel } from "@/lib/selfHealing/S3v3nPanel"
import { probeOllama, OLLAMA_BASE } from "@/lib/ai/ops-router"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * Local Ship-as-API equivalent for S3v3n Panel of Experts.
 * POST { prompt, preferSeat?, includeOwnedCloud?, seats?, handoff?: { from, to }, sessionId? }
 * Every seat answers from a real source or returns unavailable + needs. No mock fallback.
 * Never logs prompt/response bodies. Never exposes upstream secrets.
 */
export async function POST(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "s3v3n-panel:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  try {
    const body = await req.json().catch(() => ({}))
    const prompt = typeof body?.prompt === "string" ? body.prompt : ""
    if (!prompt.trim()) {
      return NextResponse.json({ ok: false, error: "prompt is required" }, { status: 400 })
    }

    const preferSeat = typeof body?.preferSeat === "string" ? body.preferSeat : undefined
    const includeOwnedCloud =
      body?.includeOwnedCloud === undefined ? true : Boolean(body.includeOwnedCloud)

    const seats = Array.isArray(body?.seats) ? body.seats.filter((x: unknown): x is string => typeof x === "string") : undefined
    const handoff =
      body?.handoff && typeof body.handoff.from === "string" && typeof body.handoff.to === "string"
        ? { from: body.handoff.from as string, to: body.handoff.to as string }
        : undefined
    const result = await runS3v3nPanel(prompt, { preferSeat, includeOwnedCloud, seats, handoff })

    // Optional evidence: hash only (no body)
    const promptHash = createHash("sha256").update(prompt).digest("hex").slice(0, 16)
    const evidencePath = persistPanelEvidence(result, { promptHash })

    return NextResponse.json({
      ok: result.ok,
      source: result.source,
      privacyMode: result.privacyMode,
      responses: result.responses,
      leaderboard: result.leaderboard,
      aggregate: result.aggregate,
      adapters: result.adapters,
      seats: result.seats,
      handoff: result.handoff,
      messages: result.messages,
      runId: result.runId,
      sessionId: typeof body?.sessionId === "string" ? body.sessionId : undefined,
      evidence: evidencePath ? { path: evidencePath, promptHash } : undefined,
      lattice_sync: false,
      hold: "HOLD_VYRNA_UNSYNC",
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "s3v3n-panel failed"
    return NextResponse.json(
      {
        ok: false,
        error: message
          .replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]")
          .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
          .slice(0, 300),
      },
      { status: 500 },
    )
  }
}

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "s3v3n-panel:GET" })
  if (authDenied) return authDenied
  const ollama = await probeOllama(1500)
  return NextResponse.json({
    ok: true,
    service: "s3v3n-panel",
    seats: [
      "twin-rag",
      "ollama",
      "axios",
      "ghostlight-vault",
      "venice",
      "groq",
      "xai",
      "openai",
    ],
    localSeats: {
      ollama: {
        online: ollama.online,
        base: OLLAMA_BASE,
        tags: ollama.tags,
        detail: ollama.detail,
        status: ollama.online ? "online" : "offline",
      },
    },
    privacyModes: ["PRIVATE_LOCAL", "PRIVATE_VENICE", "OWNED_CLOUD", "NO_SEAT_ANSWERED"],
    note: "POST { prompt } for fan-out over real seats; unavailable seats say what they need. handoff:{from,to} passes one seat's output to another (logged on the WhisperMesh whisper channel, metadata only). Seat messages: GET /api/s3v3n-panel/messages.",
    privacyFortress: "/privacy",
    privacyStatus: "/api/privacy/status",
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
  })
}
