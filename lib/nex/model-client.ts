/**
 * Live NEX model client — talks to a real local Ollama runtime.
 * Test doubles belong only in tests/, never in this module.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { NexModelClient, NexModelRequest, NexModelResult } from "./types"

export interface OllamaClientHooks {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export function createOllamaModelClient(hooks: OllamaClientHooks = {}): NexModelClient {
  const timeoutMs = hooks.timeoutMs ?? 120_000
  const fetchImpl = hooks.fetchImpl ?? fetch
  return {
    async complete(req: NexModelRequest): Promise<NexModelResult> {
      const started = Date.now()
      const url = `${req.baseUrl.replace(/\/+$/, "")}/api/chat`
      const messages = req.messages.map((m) => {
        const msg: Record<string, unknown> = { role: m.role === "tool" ? "user" : m.role, content: m.content }
        if (m.images && m.images.length) msg.images = m.images
        return msg
      })
      if (req.images && req.images.length && messages.length) {
        const last = messages[messages.length - 1]
        if (!last.images) last.images = req.images
      }
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), timeoutMs)
      try {
        const res = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: req.model, messages, stream: false }),
          signal: ctrl.signal,
        })
        const body = (await res.json().catch(() => null)) as {
          message?: { content?: string }
          error?: string
        } | null
        const text = body?.message?.content ?? null
        return {
          ok: res.ok && typeof text === "string" && text.length > 0,
          text: typeof text === "string" ? text : null,
          model: req.model,
          error: res.ok ? (text ? null : "ollama returned an empty message (no simulated completion)") : body?.error || `http ${res.status}`,
          latencyMs: Date.now() - started,
        }
      } catch (err) {
        return {
          ok: false,
          text: null,
          model: req.model,
          error: err instanceof Error ? err.message : String(err),
          latencyMs: Date.now() - started,
        }
      } finally {
        clearTimeout(t)
      }
    },
  }
}
