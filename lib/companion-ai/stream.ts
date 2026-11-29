/**
 * Companion AI — streaming model transport for the Harmonic gateway.
 *
 * HarmonicGateway.call accepts an injected ModelTransport. This one streams tokens from Ollama (/api/chat stream:true)
 * as they are generated, so the gateway still does everything else for the turn (SIGIL2VEC compile, spiral recall,
 * anti-drift + return-to-self, re-encode into memory). Other providers fall back to the gateway's own transport, and
 * "ladder" goes through the GB-80 overflow ladder (local Ollama → private tunnel → spend-gated paid rung). Those two
 * paths don't stream, so their reply arrives in one piece. Every model attempt fires onAttempt, so the UI can start a
 * new draft when the gateway retries (return-to-self) or when a tool step runs.
 */
import { makeDefaultTransport, type ModelTransport, type TransportRequest, type TransportResult } from "@/lib/harmonic/gateway"
import { defaultPodRegistry } from "@/lib/harmonic/pods"
import { ladderChat } from "@/lib/overflow-ladder/ladder"

export interface StreamHooks {
  ollamaUrl: string
  onToken: (text: string) => void
  onAttempt?: (n: number, provider: string, model: string | null, streaming: boolean) => void
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  /** non-Ollama providers (defaults to the gateway's transport) */
  fallback?: ModelTransport
  /** Ollama num_ctx (default 8192; Ollama's own default is 4k on <24 GB VRAM and tool calls break) */
  numCtx?: number
  /** thinking support for a model: true/false known, null unknown (→ `think` is omitted) */
  thinkingFor?: (model: string) => Promise<boolean | null>
  /** value sent as `think` when the model supports thinking */
  think?: boolean
  /** Hermes Agent OpenAI-compatible backend */
  hermes?: { url: string }
}

/** Build the Ollama /api/chat body. `think` is sent ONLY to models known to support thinking. */
export function ollamaChatBody(req: { model?: string; messages: unknown; temperature?: number; maxTokens?: number }, o: { numCtx: number; thinking: boolean | null; think: boolean }) {
  return {
    model: req.model,
    messages: req.messages,
    stream: true,
    ...(o.thinking === true ? { think: o.think } : {}),
    options: { temperature: req.temperature ?? 0.6, num_ctx: o.numCtx, ...(req.maxTokens ? { num_predict: req.maxTokens } : {}) },
  }
}

/** Parse an Ollama NDJSON stream. Calls onToken for every content delta; returns the full text. */
export async function readOllamaStream(body: ReadableStream<Uint8Array>, onToken: (t: string) => void): Promise<{ text: string; model: string | null; error: string | null; evalCount: number | null; evalNs: number | null }> {
  const reader = body.getReader()
  const dec = new TextDecoder()
  let buf = ""
  let text = ""
  let model: string | null = null
  let error: string | null = null
  let evalCount: number | null = null
  let evalNs: number | null = null
  const handle = (line: string) => {
    const t = line.trim()
    if (!t) return
    let j: { model?: string; message?: { content?: string }; error?: string; done?: boolean; eval_count?: number; eval_duration?: number }
    try {
      j = JSON.parse(t)
    } catch {
      return
    }
    if (j.model) model = j.model
    if (j.error) error = String(j.error)
    const c = j.message?.content
    if (c) {
      text += c
      onToken(c)
    }
    if (j.done) {
      evalCount = j.eval_count ?? null
      evalNs = j.eval_duration ?? null
    }
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf("\n")) >= 0) {
      handle(buf.slice(0, i))
      buf = buf.slice(i + 1)
    }
  }
  handle(buf)
  return { text, model, error, evalCount, evalNs }
}

export function makeStreamingTransport(h: StreamHooks): ModelTransport & { stats: () => { attempts: number; tokPerSec: number | null } } {
  let attempts = 0
  let tokPerSec: number | null = null
  const f = h.fetchImpl ?? fetch
  const fallback = h.fallback ?? makeDefaultTransport(defaultPodRegistry())
  const t = (async (req: TransportRequest): Promise<TransportResult> => {
    attempts++
    if (req.provider === "ladder") {
      h.onAttempt?.(attempts, "ladder", req.model ?? null, false)
      const r = await ladderChat({ messages: req.messages, model: req.model, maxTokens: req.maxTokens })
      if (r.ok && r.text) h.onToken(r.text)
      return { ok: r.ok, provider: `ladder:${r.rung ?? "none"}`, model: r.model, text: r.text, error: r.ok ? undefined : r.error ?? r.attempts.map((a) => `${a.rung}: ${a.reason}`).join("; ") }
    }
    if (req.provider === "hermes") {
      if (!h.hermes) return { ok: false, provider: "hermes", model: req.model ?? null, text: "", error: "Hermes Agent backend not configured" }
      h.onAttempt?.(attempts, "hermes", req.model ?? null, false)
      const { hermesChat } = await import("./model-catalog")
      const r = await hermesChat(h.hermes.url, req.model ?? "hermes-agent", req.messages as Array<{ role: string; content: string }>, h.signal)
      if (r.ok && r.text) h.onToken(r.text)
      return { ok: r.ok, provider: "hermes", model: req.model ?? null, text: r.text, error: r.error }
    }
    if (req.provider !== "ollama") {
      h.onAttempt?.(attempts, req.provider, req.model ?? null, false)
      const r = await fallback(req)
      if (r.ok && r.text) h.onToken(r.text)
      return r
    }
    h.onAttempt?.(attempts, "ollama", req.model ?? null, true)
    const timeout = AbortSignal.timeout(req.timeoutMs ?? 180_000)
    const signal = h.signal ? AbortSignal.any([h.signal, timeout]) : timeout
    try {
      const thinking = req.model && h.thinkingFor ? await h.thinkingFor(req.model).catch(() => null) : null
      const res = await f(`${h.ollamaUrl.replace(/\/$/, "")}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(ollamaChatBody(req, { numCtx: h.numCtx ?? 8192, thinking, think: h.think ?? false })),
        signal,
      })
      if (!res.ok || !res.body) {
        const detail = await res.text().catch(() => "")
        return { ok: false, provider: "ollama", model: req.model ?? null, text: "", error: `Ollama HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}` }
      }
      const r = await readOllamaStream(res.body, h.onToken)
      if (r.evalCount && r.evalNs) tokPerSec = Math.round((r.evalCount / (r.evalNs / 1e9)) * 10) / 10
      if (r.error) return { ok: false, provider: "ollama", model: r.model ?? req.model ?? null, text: r.text, error: r.error }
      return { ok: true, provider: "ollama", model: r.model ?? req.model ?? null, text: r.text }
    } catch (e) {
      const name = (e as Error)?.name
      const aborted = h.signal?.aborted
      return { ok: false, provider: "ollama", model: req.model ?? null, text: "", error: aborted ? "stopped by operator" : name === "TimeoutError" ? "model timed out" : `Ollama unreachable (${String((e as Error)?.message ?? e).slice(0, 120)})` }
    }
  }) as ModelTransport & { stats: () => { attempts: number; tokPerSec: number | null } }
  t.stats = () => ({ attempts, tokPerSec })
  return t
}
