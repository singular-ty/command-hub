export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { egressAwareFetch } from "@/lib/privacy/egress"
import { HOLD } from "@/lib/venice/characters"
import {
  assembleVeniceChatMessages,
  DEFAULT_CHAT_MAX_TOKENS,
  PACK_DIGEST_MAX,
  resolveChatMaxTokens,
  type ChatMessage,
} from "@/lib/venice/chat-pack"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * POST /api/venice/chat
 * Body: { messages, model?, pack?, continuity?, max_tokens? }
 * Proxies to Venice chat/completions with Operator-owned key.
 * When `pack` is a local character-pack id, its system_digest.md is prepended
 * as the first system message (capped at PACK_DIGEST_MAX). No pack → no
 * fabricated system prompt. Never logs bodies. Never returns the key.
 * Pulse is bayed — this route does not auto-run VENICE_PULSE_SCRIPT.
 */

function hasKey(): boolean {
  const v = process.env.VENICE_API_KEY
  return typeof v === "string" && v.trim().length > 0
}

function redact(s: string): string {
  return s
    .replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g, "[redacted-jwt]")
}

function flags() {
  return { lattice_sync: false as const, hold: HOLD }
}

function veniceBase(): string {
  return process.env.VENICE_API_URL || "https://api.venice.ai/api/v1"
}

export async function POST(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "venice/chat:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  if (!hasKey()) {
    return NextResponse.json(
      {
        ok: false,
        error: "VENICE_API_KEY absent — set Operator-owned key in .env.local (server-side only)",
        ...flags(),
      },
      { status: 503 },
    )
  }

  let body: {
    messages?: unknown
    model?: unknown
    max_tokens?: unknown
    pack?: unknown
    continuity?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON body", ...flags() }, { status: 400 })
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : null
  if (!rawMessages || rawMessages.length === 0) {
    return NextResponse.json({ ok: false, error: "messages array is required", ...flags() }, { status: 400 })
  }

  const messages: ChatMessage[] = []
  for (const m of rawMessages) {
    if (!m || typeof m !== "object") continue
    const role = typeof (m as ChatMessage).role === "string" ? (m as ChatMessage).role : ""
    const content =
      typeof (m as ChatMessage).content === "string" ? (m as ChatMessage).content : ""
    if (!role || !content.trim()) continue
    if (!["system", "user", "assistant"].includes(role)) continue
    messages.push({ role: role as ChatMessage["role"], content: content.slice(0, 32000) })
  }

  if (!messages.length) {
    return NextResponse.json(
      { ok: false, error: "no valid messages (role+content required)", ...flags() },
      { status: 400 },
    )
  }

  const assembled = assembleVeniceChatMessages({
    messages,
    pack: typeof body.pack === "string" ? body.pack : null,
    continuity: typeof body.continuity === "string" ? body.continuity : null,
  })
  if (!assembled.ok) {
    return NextResponse.json(
      { ok: false, error: assembled.error, pack: typeof body.pack === "string" ? body.pack : null, ...flags() },
      { status: assembled.status },
    )
  }

  const model =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : process.env.VENICE_OPS_MODEL || "zai-org-glm-5-2"

  const maxTokens = resolveChatMaxTokens(body.max_tokens)

  const packMeta = {
    pack: assembled.pack,
    packFile: assembled.packFile,
    packSource: assembled.pack ? ("LOCAL PACK" as const) : null,
    digestTruncated: assembled.digestTruncated,
    digestChars: assembled.digestChars,
    continuityAttached: assembled.continuityAttached,
    max_tokens: maxTokens,
  }

  const key = process.env.VENICE_API_KEY as string

  try {
    const res = await egressAwareFetch(`${veniceBase()}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: assembled.messages,
        max_tokens: maxTokens,
        stream: false,
      }),
    })

    if (!res.ok) {
      let veniceMsg = ""
      try {
        const errBody = (await res.json()) as { error?: string | { message?: string } }
        if (typeof errBody?.error === "string") veniceMsg = errBody.error
        else if (errBody?.error && typeof errBody.error === "object")
          veniceMsg = errBody.error.message || ""
      } catch {
        /* ignore body parse */
      }
      const detail = veniceMsg
        ? redact(`Venice HTTP ${res.status}: ${veniceMsg}`)
        : redact(`Venice HTTP ${res.status}`)
      return NextResponse.json(
        {
          ok: false,
          error: detail.slice(0, 300),
          model,
          ...packMeta,
          ...flags(),
        },
        { status: 502 },
      )
    }

    const data = (await res.json()) as {
      id?: string
      model?: string
      choices?: Array<{ message?: { role?: string; content?: string }; finish_reason?: string }>
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
    }

    const content = data.choices?.[0]?.message?.content || ""
    if (!content) {
      return NextResponse.json(
        {
          ok: false,
          error: "empty Venice response",
          model: data.model || model,
          ...packMeta,
          ...flags(),
        },
        { status: 502 },
      )
    }

    return NextResponse.json({
      ok: true,
      id: data.id,
      model: data.model || model,
      message: {
        role: "assistant",
        content,
      },
      finish_reason: data.choices?.[0]?.finish_reason || null,
      usage: data.usage || null,
      ...packMeta,
      ...flags(),
    })
  } catch (err) {
    const message =
      err instanceof Error ? redact(err.message).slice(0, 200) : "venice chat failed"
    return NextResponse.json(
      {
        ok: false,
        error: message,
        ...packMeta,
        ...flags(),
      },
      { status: 502 },
    )
  }
}

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "venice/chat:GET" })
  if (authDenied) return authDenied
  return NextResponse.json({
    ok: true,
    service: "venice-chat",
    usage: "POST { messages, model?, pack?, continuity?, max_tokens? } → Venice chat/completions",
    defaultMaxTokens: DEFAULT_CHAT_MAX_TOKENS,
    maxTokensCap: 4096,
    packDigestMax: PACK_DIGEST_MAX,
    keyPresent: hasKey(),
    note: "pack loads a local data/venice-characters/<id>/system_digest.md as the first system message. Not live on Venice.ai cloud. Pulse is bayed — not auto.",
    ...flags(),
  })
}

