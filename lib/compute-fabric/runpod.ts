/**
 * RunPod adapter — a single-account HTTP client against a user-supplied
 * OpenAI-compatible or Ollama endpoint. Not the system of record.
 *
 * When RUNPOD_ENDPOINT / RUNPOD_ENDPOINT_URL / RUNPOD_BASE_URL is unset the
 * adapter reports status "not_configured" and does not send a request.
 * API keys are read from RUNPOD_API_KEY and are never returned or logged.
 *
 * Multi-account RunPod chaining is not implemented (likely against RunPod ToS).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { stripSlash, type ProbeHooks } from "./probe"
import type { RunPodAdapterStatus } from "./types"
import { spendGateAllows } from "@/lib/overflow-ladder/spend-gate"

export const RUNPOD_ENDPOINT_ENVS = ["RUNPOD_ENDPOINT", "RUNPOD_ENDPOINT_URL", "RUNPOD_BASE_URL"] as const
export const RUNPOD_API_KEY_ENV = "RUNPOD_API_KEY"

const NOT_CONFIGURED_NOTE =
  "not configured — set RUNPOD_ENDPOINT or RUNPOD_ENDPOINT_URL to attach a single OpenAI-compatible or Ollama endpoint. Multi-account RunPod chaining is not implemented."

const READY_NOTE =
  "single-account adapter against the user-supplied endpoint. Multi-account RunPod chaining is not implemented."

export interface RunPodChatRequest {
  messages: Array<{ role: string; content: string }>
  model?: string
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
}

export interface RunPodChatResult {
  ok: boolean
  status: "complete" | "not_configured" | "error" | "timeout"
  text: string
  model: string | null
  latencyMs: number
  error?: string
  httpStatus?: number | null
}

function envOf(hooks?: ProbeHooks): Record<string, string | undefined> {
  return hooks?.env ?? process.env
}

export function resolveRunPodEndpoint(hooks?: ProbeHooks): { baseUrl: string; endpointEnv: string } | null {
  const env = envOf(hooks)
  for (const name of RUNPOD_ENDPOINT_ENVS) {
    const v = env[name]?.trim()
    if (v) return { baseUrl: stripSlash(v), endpointEnv: name }
  }
  return null
}

export function runPodApiKey(hooks?: ProbeHooks): string | null {
  const v = envOf(hooks)[RUNPOD_API_KEY_ENV]?.trim()
  if (!v || v.includes("placeholder")) return null
  return v
}

export function runPodStatus(hooks?: ProbeHooks): RunPodAdapterStatus {
  const resolved = resolveRunPodEndpoint(hooks)
  const key = runPodApiKey(hooks)
  if (!resolved) {
    return {
      configured: false,
      status: "not_configured",
      endpointSet: false,
      apiKeyPresent: Boolean(key),
      endpointEnv: null,
      apiKeyEnv: key ? RUNPOD_API_KEY_ENV : null,
      baseUrl: null,
      note: NOT_CONFIGURED_NOTE,
    }
  }
  return {
    configured: true,
    status: "ready",
    endpointSet: true,
    apiKeyPresent: Boolean(key),
    endpointEnv: resolved.endpointEnv,
    apiKeyEnv: RUNPOD_API_KEY_ENV,
    baseUrl: resolved.baseUrl,
    note: key ? READY_NOTE : `${READY_NOTE} RUNPOD_API_KEY is not set; requests will omit an Authorization header.`,
  }
}

export function runPodChatUrl(hooks?: ProbeHooks): string | null {
  const resolved = resolveRunPodEndpoint(hooks)
  if (!resolved) return null
  const env = envOf(hooks)
  const override = env.RUNPOD_CHAT_PATH?.trim()
  if (override) {
    return `${resolved.baseUrl}${override.startsWith("/") ? "" : "/"}${override}`
  }
  const style = (env.RUNPOD_API_STYLE || "openai").trim().toLowerCase()
  if (style === "ollama") return `${resolved.baseUrl}/api/chat`
  return `${resolved.baseUrl}/v1/chat/completions`
}

export async function runPodChat(req: RunPodChatRequest, hooks?: ProbeHooks): Promise<RunPodChatResult> {
  const started = Date.now()
  const status = runPodStatus(hooks)
  if (!status.configured || !status.baseUrl) {
    return {
      ok: false,
      status: "not_configured",
      text: "",
      model: req.model ?? null,
      latencyMs: Date.now() - started,
      error: status.note,
    }
  }
  // Spend gate (2026-11-29): paid endpoints (*.runpod.* or RUNPOD_ENDPOINT_TIER=paid) need the
  // local-data/spend-gate.allow file. Private-tunnel / unverified endpoints are not blocked.
  const gate = spendGateAllows(status.baseUrl, envOf(hooks).RUNPOD_ENDPOINT_TIER, { env: envOf(hooks) })
  if (!gate.allowed) {
    return { ok: false, status: "error", text: "", model: req.model ?? null, latencyMs: Date.now() - started, error: gate.reason }
  }
  const url = runPodChatUrl(hooks)!
  const style = (envOf(hooks).RUNPOD_API_STYLE || "openai").trim().toLowerCase()
  const body =
    style === "ollama"
      ? {
          model: req.model,
          messages: req.messages,
          stream: false,
          options: {
            temperature: req.temperature,
            num_predict: req.maxTokens,
          },
        }
      : {
          model: req.model,
          messages: req.messages,
          temperature: req.temperature,
          max_tokens: req.maxTokens,
        }

  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" }
  const key = runPodApiKey(hooks)
  if (key) headers.authorization = `Bearer ${key}`

  const timeoutMs = req.timeoutMs ?? 45_000
  return postChat(url, headers, body, timeoutMs, hooks, started, req.model ?? null)
}

async function postChat(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  hooks: ProbeHooks | undefined,
  started: number,
  fallbackModel: string | null,
): Promise<RunPodChatResult> {
  const post = hooks?.postJson ?? defaultPostJson
  const result = await post(url, headers, body, timeoutMs)
  const latencyMs = Date.now() - started
  if (result.error === "timeout") {
    return { ok: false, status: "timeout", text: "", model: fallbackModel, latencyMs, error: `timeout after ${timeoutMs}ms`, httpStatus: result.status }
  }
  if (!result.ok) {
    return {
      ok: false,
      status: "error",
      text: "",
      model: fallbackModel,
      latencyMs,
      error: result.error || (result.status != null ? `http ${result.status}` : "request failed"),
      httpStatus: result.status,
    }
  }
  const parsed = parseChatBody(result.body)
  return {
    ok: Boolean(parsed.text),
    status: parsed.text ? "complete" : "error",
    text: parsed.text,
    model: parsed.model ?? fallbackModel,
    latencyMs,
    error: parsed.text ? undefined : "empty_response",
    httpStatus: result.status,
  }
}

export function parseChatBody(body: unknown): { text: string; model: string | null } {
  if (!body || typeof body !== "object") return { text: "", model: null }
  const rec = body as Record<string, unknown>
  if (typeof rec.message === "object" && rec.message) {
    const msg = rec.message as { content?: unknown }
    if (typeof msg.content === "string") return { text: msg.content, model: typeof rec.model === "string" ? rec.model : null }
  }
  if (typeof rec.response === "string") {
    return { text: rec.response, model: typeof rec.model === "string" ? rec.model : null }
  }
  const choices = rec.choices
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const ch = choices[0] as { message?: { content?: unknown }; text?: unknown }
    const text =
      typeof ch.message?.content === "string"
        ? ch.message.content
        : typeof ch.text === "string"
          ? ch.text
          : ""
    return { text, model: typeof rec.model === "string" ? rec.model : null }
  }
  return { text: "", model: typeof rec.model === "string" ? rec.model : null }
}

export interface PostJsonResult {
  ok: boolean
  status: number | null
  body: unknown
  error?: string
}

export async function defaultPostJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<PostJsonResult> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    const text = await res.text()
    let parsed: unknown = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = text.slice(0, 240)
    }
    if (!res.ok) return { ok: false, status: res.status, body: parsed, error: `http ${res.status}` }
    return { ok: true, status: res.status, body: parsed }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const error = /abort/i.test(msg) ? "timeout" : msg
    return { ok: false, status: null, body: null, error }
  } finally {
    clearTimeout(t)
  }
}

// ---------------------------------------------------------------------------
// ADD-ONLY: RunPod serverless job submit (Σ3D-SYMTRAIN GPU training path).
// Same env contract as runPodChat. Sends nothing unless an endpoint env is set.
// Live submission is untested on the build box (no endpoint configured).
// Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
// ---------------------------------------------------------------------------
export interface RunPodJobResult {
  ok: boolean
  status: "submitted" | "not_configured" | "error" | "timeout"
  submitted: boolean
  jobId: string | null
  remoteStatus: string | null
  latencyMs: number
  error?: string
  httpStatus?: number | null
}

export function runPodRunUrl(hooks?: ProbeHooks): string | null {
  const resolved = resolveRunPodEndpoint(hooks)
  if (!resolved) return null
  const p = (envOf(hooks).RUNPOD_RUN_PATH || "/run").trim()
  return `${resolved.baseUrl}${p.startsWith("/") ? "" : "/"}${p}`
}

export function buildSymtrainJobBody(lessonPacks: unknown[], spec: Record<string, unknown> = {}) {
  return { input: { task: "symtrain.train_real", lessonPacks, spec } }
}

export async function runPodSubmitJob(body: unknown, hooks?: ProbeHooks, timeoutMs = 30_000): Promise<RunPodJobResult> {
  const started = Date.now()
  const url = runPodRunUrl(hooks)
  if (!url) {
    return { ok: false, status: "not_configured", submitted: false, jobId: null, remoteStatus: null, latencyMs: 0, error: NOT_CONFIGURED_NOTE }
  }
  const gate = spendGateAllows(url, envOf(hooks).RUNPOD_ENDPOINT_TIER, { env: envOf(hooks) })
  if (!gate.allowed) {
    return { ok: false, status: "error", submitted: false, jobId: null, remoteStatus: null, latencyMs: 0, error: gate.reason }
  }
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" }
  const key = runPodApiKey(hooks)
  if (key) headers.authorization = `Bearer ${key}`
  const post = hooks?.postJson ?? defaultPostJson
  const res = await post(url, headers, body, timeoutMs)
  const latencyMs = Date.now() - started
  if (res.error === "timeout") {
    return { ok: false, status: "timeout", submitted: false, jobId: null, remoteStatus: null, latencyMs, error: `timeout after ${timeoutMs}ms`, httpStatus: res.status }
  }
  if (!res.ok) {
    return { ok: false, status: "error", submitted: false, jobId: null, remoteStatus: null, latencyMs, error: res.error || "request failed", httpStatus: res.status }
  }
  const rec = res.body && typeof res.body === "object" ? (res.body as Record<string, unknown>) : {}
  return {
    ok: true,
    status: "submitted",
    submitted: true,
    jobId: typeof rec.id === "string" ? rec.id : null,
    remoteStatus: typeof rec.status === "string" ? rec.status : null,
    latencyMs,
    httpStatus: res.status,
  }
}
