export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { activeSkillBlock } from "@/lib/hub-skills/registry"
import { chat, type ChatProviderId } from "@/lib/llm"
import { PERSONAS, personaSystemPrompt, resolvePersonaId } from "@/lib/engines/personas"
import { requireHubAuth } from "@/lib/security/api-auth"
import { CONVERSATION_ID } from "@/lib/ai-chat/schemas"
import { appendMessage, getContext, getConversation } from "@/lib/ai-chat/store"

/**
 * POST /api/engines/:engine/chat  { messages:[{role,content}], provider?, conversationId? }
 * GET  /api/engines/:engine/chat  → persona info
 * Real LLM call (xAI / OpenAI / Venice / Groq / Ollama). 503 + needsKey when none configured.
 *
 * Persistence (add-only): with `conversationId` the server loads the prior turns from the hub-data
 * SQLite store (so the AI remembers across page refreshes), takes only the newest user message from
 * `messages`, saves it before the model call and saves the reply after. Without `conversationId` the
 * behaviour is unchanged (stateless, client-supplied history).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ engine: string }> }) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(_req, { surface: "engines/[engine]/chat:GET" })
  if (authDenied) return authDenied
  const raw = decodeURIComponent((await ctx.params).engine)
  const engine = resolvePersonaId(raw)
  if (!engine) return NextResponse.json({ ok: false, error: "unknown engine", engines: Object.keys(PERSONAS) }, { status: 404 })
  return NextResponse.json({ ok: true, id: engine, name: PERSONAS[engine].name, aliases: PERSONAS[engine].aliases })
}

const HISTORY_TURNS = 30

export async function POST(req: Request, ctx: { params: Promise<{ engine: string }> }) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "engines/[engine]/chat:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  const raw = decodeURIComponent((await ctx.params).engine)
  const engine = resolvePersonaId(raw)
  if (!engine) return NextResponse.json({ ok: false, error: "unknown engine" }, { status: 404 })
  const body = await req.json().catch(() => ({}) as any)
  const msgs = Array.isArray(body.messages) ? body.messages : typeof body.prompt === "string" ? [{ role: "user", content: body.prompt }] : []
  let messages = msgs
    .filter((m: any) => m && typeof m.content === "string")
    .slice(-20)
    .map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 8000) })) as {
    role: "user" | "assistant"
    content: string
  }[]
  if (!messages.length) return NextResponse.json({ ok: false, error: "messages required" }, { status: 400 })

  let conversationId: string | null = null
  let persisted = false
  if (body.conversationId !== undefined && body.conversationId !== null) {
    const cid = CONVERSATION_ID.safeParse(body.conversationId)
    if (!cid.success) return NextResponse.json({ ok: false, error: "bad conversationId" }, { status: 400 })
    try {
      const conv = getConversation(cid.data)
      if (!conv || conv.engine !== engine) return NextResponse.json({ ok: false, error: "conversation not found for this engine" }, { status: 404 })
      const lastUser = [...messages].reverse().find((m) => m.role === "user")
      if (!lastUser) return NextResponse.json({ ok: false, error: "a user message is required" }, { status: 400 })
      const history = getContext(conv.id, HISTORY_TURNS)
      appendMessage(conv.id, "user", lastUser.content)
      messages = [...history, lastUser]
      conversationId = conv.id
      persisted = true
    } catch (e) {
      // Storage problem must not take the chat down: fall back to the client-supplied history.
      console.error("ai-chat store unavailable:", (e as Error).message)
    }
  }

  const lastUserText = String([...messages].reverse().find((m: { role?: string }) => m.role === "user")?.content ?? "")
  const skillPack = activeSkillBlock(lastUserText)
  const res = await chat({
    messages,
    system: skillPack.block ? `${personaSystemPrompt(engine)}\n\n${skillPack.block}` : personaSystemPrompt(engine),
    provider: (body.provider as ChatProviderId) || "auto",
  })

  if (conversationId && persisted) {
    try {
      const r = res as { ok?: boolean; text?: string; provider?: string; model?: string; error?: string }
      if (r.ok && r.text) appendMessage(conversationId, "assistant", r.text, `${r.provider} · ${r.model}`)
      else appendMessage(conversationId, "assistant", `⚠ ${r.error || "request failed"}`, "error")
    } catch (e) {
      persisted = false
      console.error("ai-chat store write failed:", (e as Error).message)
    }
  }
  return NextResponse.json(
    { ...res, engine, name: PERSONAS[engine].name, conversationId, persisted, skillPacks: skillPack.applied },
    { status: res.ok ? 200 : res.needsKey ? 503 : 502 },
  )
}