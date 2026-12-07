export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { CONVERSATION_ID, PATCH_CONVERSATION_BODY } from "@/lib/ai-chat/schemas"
import { getConversation, getMessages, updateConversation } from "@/lib/ai-chat/store"

/**
 * GET   /api/ai-chat/conversations/:id → { conversation, messages }
 * PATCH /api/ai-chat/conversations/:id { title? , archived? }  (archive hides; nothing is deleted)
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireHubAuth(req, { surface: "ai-chat/conversations/[id]:GET" })
  if (denied) return denied
  const id = CONVERSATION_ID.safeParse((await ctx.params).id)
  if (!id.success) return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 })
  const conversation = getConversation(id.data)
  if (!conversation) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 })
  return NextResponse.json({ ok: true, conversation, messages: getMessages(id.data) })
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = requireHubAuth(req, { surface: "ai-chat/conversations/[id]:PATCH", requireInSecureMode: true })
  if (denied) return denied
  const id = CONVERSATION_ID.safeParse((await ctx.params).id)
  if (!id.success) return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 })
  const body = PATCH_CONVERSATION_BODY.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ ok: false, error: "bad body", issues: body.error.issues }, { status: 400 })
  const conversation = updateConversation(id.data, body.data)
  if (!conversation) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 })
  return NextResponse.json({ ok: true, conversation })
}