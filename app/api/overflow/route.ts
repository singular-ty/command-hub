export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { ladderChat, ladderStatus, type RungId } from "@/lib/overflow-ladder"

/**
 * Free/cheap overflow ladder API (G18, 2026-11-29).
 * GET  — spend gate + per-rung status (probes only allowed rungs)
 * POST — { action: "chat", prompt, model?, startAt? } walks local → tunnel → paid (gated)
 * Never logs prompt bodies or secrets. No pod create/start here: that stays a manual, gated step.
 */

const RUNGS: RungId[] = ["local-ollama", "runpod-tunnel", "runpod-api"]

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "overflow:GET" })
  if (denied) return denied
  return NextResponse.json(await ladderStatus())
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "overflow:POST" })
  if (denied) return denied
  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON" }, { status: 400 })
  }
  const action = String(body.action || "")
  if (action === "status") return NextResponse.json(await ladderStatus())
  if (action !== "chat") return NextResponse.json({ ok: false, error: "action must be chat | status" }, { status: 400 })
  const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 8000) : ""
  if (!prompt.trim()) return NextResponse.json({ ok: false, error: "prompt required" }, { status: 400 })
  const startAt = RUNGS.includes(body.startAt as RungId) ? (body.startAt as RungId) : undefined
  const model = typeof body.model === "string" && body.model.trim() ? body.model.trim().slice(0, 120) : undefined
  const result = await ladderChat({ messages: [{ role: "user", content: prompt }], model, startAt, maxTokens: 256 })
  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}
