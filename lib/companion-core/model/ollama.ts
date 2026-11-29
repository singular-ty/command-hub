/**
 * Companion Core — Ollama adapter (local first). Streams /api/chat NDJSON, passes tool schemas natively, honours
 * AbortSignal (Stop), and falls back to a fenced ```tool {json}``` text protocol only when the model reports it does
 * not support tools. Never fabricates a reply: transport/model errors come back as { ok:false, error }.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import type { ChatMessage, ToolCall } from "../types"
import type { ModelAdapter, ModelRequest, ModelResponse, ModelToolSpec } from "./adapter"

export const DEFAULT_CORE_MODEL = "huihui_ai/qwen3-abliterated:14b"
export const DEFAULT_CODE_MODEL = "huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M"

type Env = Record<string, string | undefined>

export function resolveOllamaUrl(env: Env = process.env): string {
  const raw = env.COMPANION_CORE_OLLAMA_URL?.trim() || env.OLLAMA_BASE_URL?.trim() || env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434"
  return (/^https?:\/\//.test(raw) ? raw : `http://${raw}`).replace(/\/+$/, "")
}

export function resolveCoreModels(env: Env = process.env): { chat: string; code: string } {
  return {
    chat: env.COMPANION_CORE_MODEL?.trim() || env.COMPANION_MODEL?.trim() || DEFAULT_CORE_MODEL,
    code: env.COMPANION_CORE_CODE_MODEL?.trim() || DEFAULT_CODE_MODEL,
  }
}

/** Tool names travel to the model with "." → "__" (some chat templates mangle dots); mapped back on return. */
export const wireName = (n: string) => n.replace(/\./g, "__")
export const unwireName = (n: string) => n.replace(/__/g, ".")

function toWire(m: ChatMessage): Record<string, unknown> {
  const out: Record<string, unknown> = { role: m.role, content: m.content }
  if (m.toolCalls?.length) out.tool_calls = m.toolCalls.map((c) => ({ function: { name: wireName(c.name), arguments: c.arguments } }))
  if (m.role === "tool" && m.toolName) out.tool_name = wireName(m.toolName)
  return out
}

const THINK_RE = /<think>[\s\S]*?<\/think>\s*/g
const FENCE_RE = /```tool\s*\n([\s\S]*?)```/g

/** Text-protocol fallback for models without native tools. Only well-formed JSON with a known tool name counts. */
export function parseTextToolCalls(content: string, known: Set<string>): ToolCall[] {
  const calls: ToolCall[] = []
  for (const m of content.matchAll(FENCE_RE)) {
    try {
      const j = JSON.parse(m[1]) as { tool?: string; name?: string; args?: unknown; arguments?: unknown }
      const name = String(j.tool ?? j.name ?? "")
      const args = (j.args ?? j.arguments ?? {}) as Record<string, unknown>
      if (known.has(name) && args && typeof args === "object") calls.push({ id: `t_${crypto.randomBytes(5).toString("hex")}`, name, arguments: args })
    } catch {
      /* malformed block: not a call */
    }
  }
  return calls
}

function textProtocolPrompt(tools: ModelToolSpec[]): string {
  return [
    "Tools are available. To call one, reply with ONLY a fenced block:",
    "```tool",
    '{"tool":"<name>","args":{...}}',
    "```",
    "Available tools (JSON schema of args):",
    ...tools.map((t) => `- ${t.name}: ${t.description} ${JSON.stringify(t.parameters)}`),
  ].join("\n")
}

export class OllamaAdapter implements ModelAdapter {
  readonly id = "ollama"
  constructor(private readonly baseUrl = resolveOllamaUrl(), private readonly fetchImpl: typeof fetch = fetch) {}

  async listModels(signal?: AbortSignal) {
    try {
      const r = await this.fetchImpl(`${this.baseUrl}/api/tags`, { signal: signal ?? AbortSignal.timeout(5000) })
      if (!r.ok) return { ok: false, models: [], error: `ollama /api/tags HTTP ${r.status}` }
      const j = (await r.json()) as { models?: Array<{ name: string; capabilities?: string[] }> }
      return { ok: true, models: (j.models ?? []).map((m) => ({ name: m.name, capabilities: m.capabilities })) }
    } catch (e) {
      return { ok: false, models: [], error: `ollama unreachable at ${this.baseUrl}: ${(e as Error).message}` }
    }
  }

  async chat(req: ModelRequest): Promise<ModelResponse> {
    const first = await this.once(req, true)
    if (!first.ok && req.tools?.length && /does not support tools/i.test(first.error ?? "")) {
      // Same model, text protocol. Still a real model call; tool calls are parsed, never invented.
      const sys: ChatMessage = { role: "system", content: textProtocolPrompt(req.tools) }
      const msgs = req.messages.map((m) => (m.role === "tool" ? { role: "user" as const, content: `TOOL RESULT ${m.toolName}: ${m.content}` } : { ...m, toolCalls: undefined }))
      const second = await this.once({ ...req, messages: [sys, ...msgs], tools: undefined }, false)
      if (!second.ok) return second
      const calls = parseTextToolCalls(second.content, new Set(req.tools.map((t) => t.name)))
      return { ...second, toolCalls: calls, toolMode: calls.length ? "text" : "none", content: calls.length ? second.content.replace(FENCE_RE, "").trim() : second.content }
    }
    return first
  }

  private async once(req: ModelRequest, native: boolean): Promise<ModelResponse> {
    const t0 = Date.now()
    const body: Record<string, unknown> = {
      model: req.model,
      stream: true,
      messages: req.messages.map(toWire),
      options: { temperature: req.temperature ?? 0.4, num_ctx: req.numCtx ?? 8192 },
    }
    if (native && req.tools?.length) body.tools = req.tools.map((t) => ({ type: "function", function: { name: wireName(t.name), description: t.description, parameters: t.parameters } }))
    let res: Response
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: req.signal })
    } catch (e) {
      const aborted = (e as Error).name === "AbortError" || req.signal?.aborted
      return { ok: false, content: "", toolCalls: [], toolMode: "none", model: req.model, error: aborted ? "cancelled" : `ollama unreachable at ${this.baseUrl}: ${(e as Error).message}`, durationMs: Date.now() - t0 }
    }
    if (!res.ok || !res.body) {
      const txt = await res.text().catch(() => "")
      return { ok: false, content: "", toolCalls: [], toolMode: "none", model: req.model, error: `ollama HTTP ${res.status}: ${txt.slice(0, 300)}`, durationMs: Date.now() - t0 }
    }
    let content = ""
    const calls: ToolCall[] = []
    let evalCount: number | undefined
    let promptEvalCount: number | undefined
    let timings: ModelResponse["timings"]
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ""
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let nl: number
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line) continue
          const j = JSON.parse(line) as { message?: { content?: string; tool_calls?: Array<{ function: { name: string; arguments: unknown } }> }; error?: string; done?: boolean; eval_count?: number; prompt_eval_count?: number; load_duration?: number; prompt_eval_duration?: number; eval_duration?: number; total_duration?: number }
          if (j.error) return { ok: false, content, toolCalls: [], toolMode: "none", model: req.model, error: `ollama: ${j.error}`, durationMs: Date.now() - t0 }
          const piece = j.message?.content ?? ""
          if (piece) {
            content += piece
            req.onToken?.(piece)
          }
          for (const tc of j.message?.tool_calls ?? []) {
            const a = typeof tc.function.arguments === "string" ? safeJson(tc.function.arguments) : tc.function.arguments
            calls.push({ id: `t_${crypto.randomBytes(5).toString("hex")}`, name: unwireName(tc.function.name), arguments: (a && typeof a === "object" ? a : {}) as Record<string, unknown> })
          }
          if (j.done) {
            evalCount = j.eval_count
            promptEvalCount = j.prompt_eval_count
            const ms = (ns?: number) => (typeof ns === "number" ? Math.round(ns / 1e6) : null)
            timings = { loadMs: ms(j.load_duration), promptEvalMs: ms(j.prompt_eval_duration), evalMs: ms(j.eval_duration), totalMs: ms(j.total_duration) }
          }
        }
      }
    } catch (e) {
      const aborted = (e as Error).name === "AbortError" || req.signal?.aborted
      return { ok: false, content, toolCalls: [], toolMode: "none", model: req.model, error: aborted ? "cancelled" : `stream error: ${(e as Error).message}`, durationMs: Date.now() - t0 }
    }
    return { ok: true, content: content.replace(THINK_RE, "").trim(), toolCalls: calls, toolMode: calls.length ? "native" : "none", model: req.model, evalCount, promptEvalCount, timings, durationMs: Date.now() - t0 }
  }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}
