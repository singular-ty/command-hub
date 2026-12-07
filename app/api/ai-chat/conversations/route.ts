export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { isPersonaId } from "@/lib/engines/personas"
import { CREATE_CONVERSATION_BODY, LIST_QUERY } from "@/lib/ai-chat/schemas"
import { createConversation, listConversations } from "@/lib/ai-chat/store"

/**
 * GET  /api/ai-chat/conversations?engine=axios[&limit=50&includeArchived=1] → thread list (newest first)
 * POST /api/ai-chat/conversations { engine, title?, messages? }             → new thread (optionally seeded)
 * Stored in the hub-data volume (see lib/ai-chat/store.ts).
 */
export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "ai-chat/conversations:GET" })
  if (denied) return denied
  const url = new URL(req.url)
  const parsed = LIST_QUERY.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) return NextResponse.json({ ok: false, error: "bad query", issues: parsed.error.issues }, { status: 400 })
  return NextResponse.json({ ok: true, conversations: listConversations(parsed.data) })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "ai-chat/conversations:POST", requireInSecureMode: true })
  if (denied) return denied
  const raw = await req.json().catch(() => null)
  const parsed = CREATE_CONVERSATION_BODY.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ ok: false, error: "bad body", issues: parsed.error.issues }, { status: 400 })
  if (!isPersonaId(parsed.data.engine)) return NextResponse.json({ ok: false, error: "unknown engine" }, { status: 404 })
  const conversation = createConversation(parsed.data.engine, parsed.data.title, parsed.data.messages ?? [])
  return NextResponse.json({ ok: true, conversation }, { status: 201 })
}