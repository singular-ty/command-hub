/**
 * TOKEN_FALLBACK — the real model call made when the symbolic pool misses.
 *
 * BRAIN_MODEL_MODE (default "local"):
 *   off   → never call a model; misses return state=model_unavailable
 *   local → local Ollama only (http://127.0.0.1:11434 or OLLAMA_BASE_URL); nothing leaves the box
 *   auto  → local Ollama if it is up; otherwise one configured cloud provider (that call does not switch bills)
 *   cloud → one configured cloud provider, strict; not a silent hop to local or to a second bill
 * If no model is reachable the result is { ok:false, state:"model_unavailable" } — never placeholder text.
 */
import { chat, pickChatProvider } from "@/lib/llm"
import { ollamaTags } from "./embedder"

export type ModelMode = "off" | "local" | "auto" | "cloud"

export type ModelResult = {
  ok: boolean
  state: "model_answer" | "model_unavailable" | "model_error"
  provider: string | null
  model: string | null
  text: string
  error?: string
  latencyMs: number
}

export type ModelClient = (prompt: string, ctx: { lane: string; taskClass: string }) => Promise<ModelResult>

export function modelMode(): ModelMode {
  const m = (process.env.BRAIN_MODEL_MODE || "local").trim().toLowerCase()
  return m === "off" || m === "auto" || m === "cloud" ? m : "local"
}

export const BRAIN_SYSTEM_PROMPT =
  "You are the token-fallback lane of the Singular/ty Command Hub brain-hemisphere runtime. " +
  "Answer the operator's question directly and factually in at most 4 sentences. " +
  "If you do not know, say so plainly. Do not invent tool output, scan results, or credentials."

/** Choose a pulled Ollama chat model: BRAIN_OLLAMA_MODEL / OLLAMA_OPS_MODEL if pulled, else first non-embedding tag. */
export function chooseOllamaModel(tags: string[]): string | null {
  const wanted = [process.env.BRAIN_OLLAMA_MODEL?.trim(), process.env.OLLAMA_OPS_MODEL?.trim()].filter(Boolean) as string[]
  for (const w of wanted) {
    const hit = tags.find((t) => t === w || t === `${w}:latest` || t.startsWith(`${w}:`))
    if (hit) return hit
  }
  return tags.find((t) => !/embed|bge|minilm|e5-/i.test(t)) ?? null
}

export const defaultModelClient: ModelClient = async (prompt, ctx) => {
  const started = Date.now()
  const mode = modelMode()
  const done = (r: Omit<ModelResult, "latencyMs">): ModelResult => ({ ...r, latencyMs: Date.now() - started })
  if (mode === "off") {
    return done({ ok: false, state: "model_unavailable", provider: null, model: null, text: "", error: "BRAIN_MODEL_MODE=off" })
  }
  const messages = [{ role: "user", content: `[lane=${ctx.lane} class=${ctx.taskClass}] ${prompt}`.slice(0, 6000) }]
  const tags = mode === "cloud" ? null : await ollamaTags()
  const ollamaModel = tags ? chooseOllamaModel(tags) : null

  if (mode === "local" || (mode === "auto" && ollamaModel)) {
    if (!tags) {
      return done({ ok: false, state: "model_unavailable", provider: "ollama", model: null, text: "", error: "ollama_unreachable" })
    }
    if (!ollamaModel) {
      return done({ ok: false, state: "model_unavailable", provider: "ollama", model: null, text: "", error: "ollama_up_no_chat_model_pulled" })
    }
    const r = await chat({
      provider: "ollama",
      strictProvider: true,
      model: ollamaModel,
      system: BRAIN_SYSTEM_PROMPT,
      messages,
      temperature: 0.2,
      timeoutMs: Number(process.env.BRAIN_MODEL_TIMEOUT_MS) || 90_000,
    })
    if (!r.ok || !r.text) {
      return done({ ok: false, state: "model_error", provider: "ollama", model: ollamaModel, text: "", error: r.error || "empty_response" })
    }
    return done({ ok: true, state: "model_answer", provider: "ollama", model: r.model, text: r.text })
  }

  if (mode === "cloud") {
    const remote = await pickChatProvider("remote")
    if (!remote) {
      return done({ ok: false, state: "model_unavailable", provider: null, model: null, text: "", error: "no remote provider configured" })
    }
    const cloud = await chat({
      provider: remote,
      strictProvider: true,
      system: BRAIN_SYSTEM_PROMPT,
      messages,
      maxTokens: 400,
      temperature: 0.2,
      timeoutMs: Number(process.env.BRAIN_MODEL_TIMEOUT_MS) || 60_000,
    })
    if (!cloud.ok) {
      return done({ ok: false, state: cloud.needsKey ? "model_unavailable" : "model_error", provider: cloud.provider, model: cloud.model, text: "", error: cloud.error || "model_failed" })
    }
    if (!cloud.text) return done({ ok: false, state: "model_error", provider: cloud.provider, model: cloud.model, text: "", error: "empty_response" })
    return done({ ok: true, state: "model_answer", provider: cloud.provider, model: cloud.model, text: cloud.text })
  }

  // auto and no local model → one provider, no second bill if that call fails
  const r = await chat({
    provider: "auto",
    strictProvider: true,
    system: BRAIN_SYSTEM_PROMPT,
    messages,
    maxTokens: 400,
    temperature: 0.2,
    timeoutMs: Number(process.env.BRAIN_MODEL_TIMEOUT_MS) || 60_000,
  })
  if (!r.ok) {
    return done({
      ok: false,
      state: r.needsKey ? "model_unavailable" : "model_error",
      provider: r.provider,
      model: r.model,
      text: "",
      error: r.error || "model_failed",
    })
  }
  if (!r.text) return done({ ok: false, state: "model_error", provider: r.provider, model: r.model, text: "", error: "empty_response" })
  return done({ ok: true, state: "model_answer", provider: r.provider, model: r.model, text: r.text })
}
