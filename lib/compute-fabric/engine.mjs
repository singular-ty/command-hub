/**
 * Compute-fabric engine shared by TypeScript routes and lib/llm/core.mjs.
 * Plain data in and out. No secrets in return values.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { appendFileSync, mkdirSync } from "node:fs"
import path from "node:path"

let dataDirOverride = null
let policyHook = null
/** Null means "use env or the 2000 ms default". */
let policyTimeoutOverride = null
export const DEFAULT_POLICY_TIMEOUT_MS = 2000

export function setEngineDataDir(dir) {
  dataDirOverride = dir || null
}

/** @param {((request: object) => ({verdict: string, reason: string} | Promise<{verdict: string, reason: string}>)) | null} fn */
export function setPolicyHook(fn) {
  policyHook = typeof fn === "function" ? fn : null
}

export function getPolicyHook() {
  return policyHook
}

/** Positive milliseconds. Pass null to clear the override. */
export function setPolicyTimeoutMs(ms) {
  if (ms == null) {
    policyTimeoutOverride = null
    return
  }
  const n = Number(ms)
  if (!Number.isFinite(n) || n <= 0) {
    policyTimeoutOverride = null
    return
  }
  policyTimeoutOverride = n
}

export function policyTimeoutMs(explicit) {
  if (explicit != null && Number.isFinite(Number(explicit)) && Number(explicit) > 0) return Number(explicit)
  if (policyTimeoutOverride != null) return policyTimeoutOverride
  const fromEnv = Number(process.env.POLICY_HOOK_TIMEOUT_MS)
  if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv
  return DEFAULT_POLICY_TIMEOUT_MS
}

/**
 * Default local-first veto. Remote candidates are denied unless classification
 * is exactly "remote-ok". Does not issue approvals.
 * @param {object} request
 */
export function defaultPolicy(request) {
  const classification = request && request.classification ? String(request.classification) : "local-only"
  const locality = request && (request.locality === "local" || request.locality === "remote") ? request.locality : null
  if (locality === "remote" && classification !== "remote-ok") {
    return { verdict: "deny", reason: "policy_denied: PRIVATE-tagged or local-only context never leaves local" }
  }
  return { verdict: "allow", reason: "local-first" }
}

const VERDICTS = new Set(["allow", "deny", "needs-approval", "frozen"])

/** Anything other than the four verdict strings is a denial. The hook's own reason is not trusted. */
export function classifyPolicyResult(out) {
  if (out == null) return { verdict: "deny", reason: "policy hook returned null" }
  if (typeof out !== "object" || Array.isArray(out)) return { verdict: "deny", reason: "policy hook returned a malformed verdict" }
  if (!Object.prototype.hasOwnProperty.call(out, "verdict") || out.verdict == null || String(out.verdict).trim() === "") {
    return { verdict: "deny", reason: "policy hook returned a malformed verdict" }
  }
  const verdict = String(out.verdict)
  if (!VERDICTS.has(verdict)) return { verdict: "deny", reason: `policy hook returned an unknown verdict: ${verdict.slice(0, 80)}` }
  const reason = out.reason != null ? String(out.reason) : ""
  return { verdict, reason }
}

function hookError(err, kind) {
  const message = err instanceof Error ? err.message : String(err ?? "")
  return { verdict: "deny", reason: `policy hook ${kind}: ${message.slice(0, 200)}` }
}

/**
 * Fail closed. A throw, rejection, timeout, null, or verdict outside
 * allow|deny|needs-approval|frozen becomes verdict "deny". Never "allow".
 * @param {object} request
 * @param {{ timeoutMs?: number }} [opts]
 */
export async function consultPolicy(request, opts = {}) {
  const plain = JSON.parse(JSON.stringify(request ?? {}))
  const hook = policyHook || defaultPolicy
  const timeoutMs = policyTimeoutMs(opts.timeoutMs)
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`policy hook timed out after ${timeoutMs}ms`)
      err.code = "POLICY_TIMEOUT"
      reject(err)
    }, timeoutMs)
  })
  const invocation = new Promise((resolve, reject) => {
    try {
      const result = hook(plain)
      if (result && typeof result.then === "function") {
        result.then(resolve, (err) => {
          const wrapped = err instanceof Error ? err : new Error(String(err))
          wrapped.policyHookKind = "rejected"
          reject(wrapped)
        })
      } else {
        resolve(result)
      }
    } catch (err) {
      const wrapped = err instanceof Error ? err : new Error(String(err))
      wrapped.policyHookKind = "threw"
      reject(wrapped)
    }
  })
  invocation.catch(() => {})
  try {
    const out = await Promise.race([invocation, timeout])
    const decision = classifyPolicyResult(out)
    if (decision.verdict !== "allow" && decision.verdict !== "deny" && decision.verdict !== "needs-approval" && decision.verdict !== "frozen") {
      return { verdict: "deny", reason: "policy hook returned a malformed verdict" }
    }
    return decision
  } catch (err) {
    if (err && err.code === "POLICY_TIMEOUT") return { verdict: "deny", reason: err.message }
    return hookError(err, err && err.policyHookKind === "threw" ? "threw" : "rejected")
  } finally {
    clearTimeout(timer)
  }
}

function clean(v) {
  const s = v == null ? "" : String(v).trim()
  if (!s || s.toLowerCase().includes("placeholder")) return ""
  return s
}

function first(env, names) {
  for (const name of names) {
    const value = clean(env?.[name])
    if (value) return { name, value }
  }
  return null
}

function redact(s) {
  return String(s || "")
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, "[redacted]")
    .replace(/xai-[a-zA-Z0-9_-]{8,}/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
}

export function ollamaBase(env, override) {
  if (override) return String(override).replace(/\/+$/, "")
  const hit = first(env || {}, ["OLLAMA_BASE_URL", "LOCAL_LLM_BASE_URL", "OLLAMA_HOST"])
  const raw = hit?.value || "http://127.0.0.1:11434"
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`
  return withScheme.replace(/\/+$/, "")
}

const SPECS = [
  { id: "ollama-local", aliases: ["ollama", "local"], legacyId: "ollama", label: "Ollama (local)", locality: "local", billing: "unmetered", wire: "ollama", keyEnv: [], urlEnv: ["OLLAMA_BASE_URL", "LOCAL_LLM_BASE_URL", "OLLAMA_HOST"], defaultBase: "http://127.0.0.1:11434", path: "/api/chat", modelEnv: ["OLLAMA_OPS_MODEL", "LOCAL_LLM_MODEL"], kind: "ollama", capabilities: ["text", "code", "vision", "embedding"] },
  { id: "hermes-local", aliases: ["hermes"], legacyId: "hermes", label: "Hermes api_server", locality: "local", billing: "unmetered", wire: "openai", keyEnv: ["HERMES_API_KEY"], urlEnv: ["HERMES_API_BASE_URL"], defaultBase: "", path: "/chat/completions", modelEnv: [], kind: "hermes", capabilities: ["text", "code"] },
  { id: "openai-api", aliases: ["openai"], legacyId: "openai", label: "OpenAI", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["OPENAI_API_KEY"], urlEnv: ["OPENAI_BASE_URL"], defaultBase: "https://api.openai.com/v1", path: "/chat/completions", modelEnv: ["OPENAI_OPS_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "anthropic", aliases: [], legacyId: "anthropic", label: "Anthropic", locality: "remote", billing: "metered", wire: "anthropic", keyEnv: ["ANTHROPIC_API_KEY"], urlEnv: ["ANTHROPIC_BASE_URL"], defaultBase: "https://api.anthropic.com", path: "/v1/messages", modelEnv: ["ANTHROPIC_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "xai", aliases: [], legacyId: "xai", label: "xAI", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["XAI_API_KEY"], urlEnv: ["XAI_BASE_URL"], defaultBase: "https://api.x.ai/v1", path: "/chat/completions", modelEnv: ["XAI_OPS_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "venice", aliases: [], legacyId: "venice", label: "Venice", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["VENICE_API_KEY"], urlEnv: ["VENICE_API_URL"], defaultBase: "https://api.venice.ai/api/v1", path: "/chat/completions", modelEnv: ["VENICE_OPS_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "runpod", aliases: ["sigpod", "runpod-primary"], legacyId: "runpod", label: "RunPod / SigPod", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["RUNPOD_API_KEY"], urlEnv: ["RUNPOD_ENDPOINT", "RUNPOD_ENDPOINT_URL", "RUNPOD_BASE_URL"], defaultBase: "", path: "/v1/chat/completions", modelEnv: ["RUNPOD_MODEL"], kind: "runpod", capabilities: ["text"] },
  { id: "groq", aliases: [], legacyId: "groq", label: "Groq", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["GROQ_API_KEY", "AI_GROQ_API_KEY"], urlEnv: ["GROQ_BASE_URL"], defaultBase: "https://api.groq.com/openai/v1", path: "/chat/completions", modelEnv: ["GROQ_OPS_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "openrouter", aliases: [], legacyId: "openrouter", label: "OpenRouter", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["OPENROUTER_API_KEY"], urlEnv: ["OPENROUTER_BASE_URL"], defaultBase: "https://openrouter.ai/api/v1", path: "/chat/completions", modelEnv: ["OPENROUTER_MODEL"], kind: "metered", capabilities: ["text"] },
  { id: "openai-compatible", aliases: ["openai-compat"], legacyId: "openai-compatible", label: "OpenAI-compatible endpoint", locality: "remote", billing: "metered", wire: "openai", keyEnv: ["COMPUTE_OPENAI_API_KEY", "OPENAI_API_KEY"], urlEnv: ["COMPUTE_OPENAI_BASE_URL"], defaultBase: "", path: "/chat/completions", modelEnv: ["COMPUTE_OPENAI_MODEL", "OPENAI_OPS_MODEL"], kind: "compat", capabilities: ["text"] },
]

export function providerSpecs() {
  return SPECS.map((s) => s.id)
}

export function findSpec(id) {
  const n = String(id || "").trim().toLowerCase()
  return SPECS.find((s) => s.id === n || s.legacyId === n || s.aliases.includes(n)) || null
}

function materialize(spec, env, ollama) {
  const key = first(env, spec.keyEnv)
  const url = first(env, spec.urlEnv)
  const envNames = [...spec.urlEnv, ...spec.keyEnv]
  const base = {
    id: spec.id,
    aliases: spec.aliases.slice(),
    legacyId: spec.legacyId,
    label: spec.label,
    locality: spec.locality,
    billing: spec.billing,
    capabilities: spec.capabilities.slice(),
    envNames,
    keyPresent: Boolean(key),
    wire: spec.wire,
  }
  if (spec.kind === "hermes") {
    return {
      ...base,
      status: "unavailable",
      readiness: "exists-not-enabled",
      baseUrl: url ? url.value.replace(/\/+$/, "") : null,
      note: "exists, not enabled. Hermes has an OpenAI-compatible api_server, but it is off unless HERMES_API_BASE_URL and HERMES_API_KEY are set and a live GET /models probe returns JSON. Not a working seat.",
    }
  }
  if (spec.kind === "ollama") {
    const baseUrl = ollamaBase(env, ollama?.baseUrl || null)
    const reachable = Boolean(ollama?.reachable)
    return {
      ...base,
      status: reachable ? "available" : "unreachable",
      readiness: reachable ? "ready" : "unreachable",
      baseUrl,
      note: reachable ? `probed at ${baseUrl}` : `local Ollama not reachable at ${baseUrl}`,
    }
  }
  if (spec.kind === "runpod") {
    const ready = Boolean(url)
    return {
      ...base,
      status: ready ? "available" : "unavailable",
      readiness: ready ? "configured" : "unavailable",
      baseUrl: ready ? url.value.replace(/\/+$/, "") : null,
      note: ready ? `configured (${url.name})` : "unavailable until RUNPOD_ENDPOINT or RUNPOD_ENDPOINT_URL is set",
    }
  }
  if (spec.kind === "compat") {
    const ready = Boolean(url) && Boolean(key)
    return {
      ...base,
      status: ready ? "available" : "unavailable",
      readiness: ready ? "configured" : "unavailable",
      baseUrl: ready ? url.value.replace(/\/+$/, "") : null,
      note: ready ? "configured" : "unavailable until COMPUTE_OPENAI_BASE_URL and an API key are set",
    }
  }
  const baseUrl = (url?.value || spec.defaultBase).replace(/\/+$/, "")
  const ready = Boolean(key) && Boolean(baseUrl)
  return {
    ...base,
    status: ready ? "available" : "unavailable",
    readiness: ready ? "configured" : "unavailable",
    baseUrl: ready ? baseUrl : null,
    note: ready ? "configured; not probed" : `unavailable until ${spec.keyEnv[0]} is set`,
  }
}

export function listProviders(env = {}, ollama) {
  return SPECS.map((s) => materialize(s, env, ollama))
}

export function resolveProvider(id, env = {}, ollama) {
  const spec = findSpec(id)
  if (!spec) return null
  return materialize(spec, env, ollama)
}

export function adapterHttpConfig(provider, env = {}) {
  const spec = findSpec(provider)
  if (!spec || spec.kind === "ollama" || spec.kind === "hermes" || spec.kind === "runpod") {
    return { configured: false, baseUrl: null, keyEnvName: null, key: null, url: null }
  }
  const key = first(env, spec.keyEnv)
  const url = first(env, spec.urlEnv)
  if (spec.kind === "compat" && !url) {
    return { configured: false, baseUrl: null, keyEnvName: key?.name ?? spec.keyEnv[0], key: null, url: null }
  }
  const base = (url?.value || spec.defaultBase).replace(/\/+$/, "")
  const configured = Boolean(key) && Boolean(base)
  return {
    configured,
    baseUrl: configured ? base : null,
    keyEnvName: key?.name ?? spec.keyEnv[0],
    key: configured ? key.value : null,
    url: configured ? `${base}${spec.path}` : null,
  }
}

const REMOTE_AUTO = ["xai", "openai-api", "venice", "groq"]

function firstAvailableRemote(env) {
  for (const id of REMOTE_AUTO) {
    const spec = findSpec(id)
    const view = materialize(spec, env)
    if (view.status === "available") return spec
  }
  return null
}

export function planProvider(input = {}) {
  const env = input.env || {}
  const name = String(input.provider || "auto").trim().toLowerCase()
  const ollamaUp = Boolean(input.ollamaUp)
  const ollama = { reachable: ollamaUp, baseUrl: input.ollamaBase || null }
  if (input.remoteOnly || name === "remote") {
    const hit = firstAvailableRemote(env)
    if (!hit) {
      return { ok: false, providerId: null, legacy: null, needsKey: true, outcome: "not_configured", error: "No remote provider configured. Set XAI_API_KEY, OPENAI_API_KEY, VENICE_API_KEY, or GROQ_API_KEY.", privacy: "remote-ok", locality: "remote", billing: "metered", model: "" }
    }
    return planOk(hit, env, "remote-ok", input.ollamaModels)
  }
  if (name && name !== "auto") {
    if (name === "hermes" || name === "hermes-local") {
      return { ok: false, providerId: "hermes-local", legacy: "hermes", needsKey: !clean(env.HERMES_API_KEY), outcome: "not_configured", error: "hermes-local exists, not enabled", privacy: "local-only", locality: "local", billing: "unmetered", model: "", hermes: true }
    }
    const spec = findSpec(name)
    if (!spec) {
      return { ok: false, providerId: null, legacy: null, needsKey: false, outcome: "not_configured", error: `unsupported provider '${name}'`, privacy: "local-only", locality: null, billing: null, model: "" }
    }
    const view = materialize(spec, env, ollama)
    if (view.status !== "available") {
      const needsKey = spec.billing === "metered"
      return {
        ok: false,
        providerId: spec.id,
        legacy: spec.legacyId,
        needsKey,
        outcome: view.status === "unreachable" ? "runtime_unreachable" : "not_configured",
        error: needsKey ? `${spec.keyEnv[0]} not set` : `${spec.legacyId} is not reachable`,
        privacy: spec.locality === "local" ? "local-only" : "remote-ok",
        locality: spec.locality,
        billing: spec.billing,
        model: "",
      }
    }
    return planOk(spec, env, spec.locality === "local" ? "local-only" : "remote-ok", input.ollamaModels)
  }
  if (ollamaUp) return planOk(findSpec("ollama-local"), env, "local-only", input.ollamaModels)
  const remote = firstAvailableRemote(env)
  if (remote) return planOk(remote, env, "remote-ok", input.ollamaModels)
  return { ok: false, providerId: null, legacy: null, needsKey: true, outcome: "not_configured", error: "No AI provider configured. Set one of XAI_API_KEY, OPENAI_API_KEY, VENICE_API_KEY, GROQ_API_KEY in .env.local, or run Ollama locally.", privacy: "local-only", locality: null, billing: null, model: "" }
}

function planOk(spec, env, privacy, ollamaModels) {
  let model = ""
  if (spec.id === "ollama-local") {
    const preferred = first(env, spec.modelEnv)
    const models = Array.isArray(ollamaModels) ? ollamaModels : []
    model = preferred?.value || models.find((m) => !/embed/i.test(m)) || models[0] || ""
  }
  return { ok: true, providerId: spec.id, legacy: spec.legacyId, privacy, locality: spec.locality, billing: spec.billing, model, outcome: "routed" }
}

export async function probeHermes(env = {}, fetchImpl = fetch) {
  const baseRaw = clean(env.HERMES_API_BASE_URL)
  const key = clean(env.HERMES_API_KEY)
  if (!baseRaw || !key) {
    return { ok: false, readiness: "exists-not-enabled", status: "unavailable", models: [], error: "hermes-local exists, not enabled", baseUrl: baseRaw || null }
  }
  const base = baseRaw.replace(/\/+$/, "")
  const url = /\/v1$/i.test(base) ? `${base}/models` : `${base}/v1/models`
  try {
    const res = await fetchImpl(url, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(2500) })
    const ctype = String(res.headers?.get?.("content-type") || "").toLowerCase()
    const text = await res.text()
    const html = ctype.includes("html") || /^\s*</.test(text)
    if (!res.ok || html) {
      return { ok: false, readiness: "exists-not-enabled", status: "unreachable", models: [], error: html ? "probe returned HTML, not an API" : `probe HTTP ${res.status}`, baseUrl: base }
    }
    let body
    try {
      body = JSON.parse(text)
    } catch {
      return { ok: false, readiness: "exists-not-enabled", status: "unreachable", models: [], error: "probe was not JSON", baseUrl: base }
    }
    const fromData = Array.isArray(body?.data) ? body.data.map((m) => (m && (m.id || m.name)) || "").filter(Boolean) : null
    const fromModels = Array.isArray(body?.models) ? body.models.map((m) => (typeof m === "string" ? m : m?.name || m?.id || "")).filter(Boolean) : null
    if (!fromData && !fromModels) {
      return { ok: false, readiness: "exists-not-enabled", status: "unreachable", models: [], error: "probe JSON had no model list", baseUrl: base }
    }
    return { ok: true, readiness: "ready", status: "available", models: fromData || fromModels, error: null, baseUrl: base }
  } catch (e) {
    return { ok: false, readiness: "exists-not-enabled", status: "unreachable", models: [], error: redact(e?.message || e).slice(0, 200), baseUrl: base }
  }
}

function extractText(wire, body) {
  if (!body || typeof body !== "object") return ""
  if (wire === "anthropic") {
    const content = body.content
    if (!Array.isArray(content)) return ""
    return content.map((p) => (p && p.type === "text" && typeof p.text === "string" ? p.text : "")).join("")
  }
  if (wire === "ollama") {
    if (body.message && typeof body.message.content === "string") return body.message.content
    if (typeof body.response === "string") return body.response
  }
  const choices = body.choices
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const msg = choices[0].message
    if (msg && typeof msg.content === "string") return msg.content
    if (typeof choices[0].text === "string") return choices[0].text
  }
  return ""
}

function chatUrl(spec, base) {
  const b = String(base || "").replace(/\/+$/, "")
  if (spec.id === "hermes-local") return /\/v1$/i.test(b) ? `${b}/chat/completions` : `${b}/v1/chat/completions`
  return `${b}${spec.path}`
}

function buildPayload(spec, model, messages, opts) {
  if (spec.wire === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n")
    const body = {
      model,
      max_tokens: opts.maxTokens ?? 512,
      messages: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content })),
    }
    if (system) body.system = system
    if (opts.stream) body.stream = true
    return body
  }
  if (spec.wire === "ollama") {
    const options = {}
    if (opts.temperature != null) options.temperature = opts.temperature
    if (opts.maxTokens != null) options.num_predict = opts.maxTokens
    return { model, messages, stream: Boolean(opts.stream), options }
  }
  const body = { model, messages }
  if (opts.maxTokens != null) body.max_tokens = opts.maxTokens
  if (opts.temperature != null) body.temperature = opts.temperature
  if (opts.stream) body.stream = true
  return body
}

function buildHeaders(spec, key) {
  const headers = { "content-type": "application/json", accept: optsAccept(spec, true) }
  if (spec.wire === "anthropic") {
    headers["x-api-key"] = key
    headers["anthropic-version"] = "2023-06-01"
  } else if (key) headers.authorization = `Bearer ${key}`
  return headers
}

function optsAccept() {
  return "application/json"
}

async function defaultPost(url, headers, body, timeoutMs, signal) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const onAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener("abort", onAbort, { once: true })
  }
  try {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal })
    const text = await res.text()
    let parsed = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = text.slice(0, 240)
    }
    if (!res.ok) return { ok: false, status: res.status, body: parsed, error: `http ${res.status}` }
    return { ok: true, status: res.status, body: parsed }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const aborted = signal?.aborted
    return { ok: false, status: null, body: null, error: aborted ? "cancelled" : /abort/i.test(msg) ? "timeout" : msg }
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener("abort", onAbort)
  }
}

async function readTokenStream(res, wire, onToken, started) {
  if (!res.body || typeof res.body.getReader !== "function") {
    const text = await res.text()
    let parsed = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = null
    }
    const out = extractText(wire, parsed)
    return { text: out, ttftMs: out ? Date.now() - started : null }
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ""
  let text = ""
  let ttftMs = null
  const take = (chunk) => {
    if (!chunk) return
    if (ttftMs == null) ttftMs = Date.now() - started
    text += chunk
    if (onToken) onToken(chunk)
  }
  const line = (raw) => {
    const t = raw.trim()
    if (!t) return
    if (wire === "ollama") {
      try {
        const j = JSON.parse(t)
        if (j.message && typeof j.message.content === "string") take(j.message.content)
        else if (typeof j.response === "string") take(j.response)
      } catch {
        /* not a token */
      }
      return
    }
    const payload = t.startsWith("data:") ? t.slice(5).trim() : t
    if (!payload || payload === "[DONE]") return
    try {
      const j = JSON.parse(payload)
      if (wire === "anthropic" && j.type === "content_block_delta" && j.delta && typeof j.delta.text === "string") take(j.delta.text)
      const delta = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content
      if (typeof delta === "string") take(delta)
    } catch {
      /* keep-alive */
    }
  }
  for (;;) {
    const step = await reader.read()
    if (step.done) break
    buf += dec.decode(step.value, { stream: true })
    let i
    while ((i = buf.indexOf("\n")) >= 0) {
      line(buf.slice(0, i))
      buf = buf.slice(i + 1)
    }
  }
  if (buf.trim()) line(buf)
  return { text, ttftMs }
}

/**
 * One provider, one attempt. Never selects a different provider.
 */
export async function dispatchChat(opts = {}) {
  const started = opts.startedAt ?? Date.now()
  const spec = findSpec(opts.providerId)
  const fail = (status, error, extra = {}) => ({
    ok: false,
    status,
    text: "",
    model: opts.model ?? null,
    httpStatus: extra.httpStatus ?? null,
    fetched: Boolean(extra.fetched),
    error,
    endpoint: extra.endpoint ?? null,
    ttftMs: null,
    totalMs: Date.now() - started,
  })
  if (!spec) return fail("not_configured", `not_configured: ${opts.providerId || "provider"} adapter has no key or base URL in env`)
  if (spec.kind === "hermes" && !opts.hermesProbe?.ok) {
    return fail("not_configured", "not_configured: hermes-local exists, not enabled")
  }
  if (opts.signal?.aborted) return fail("cancelled", "cancelled")
  const env = opts.env || {}
  const view = materialize(spec, env, opts.ollama)
  const baseUrl = spec.kind === "hermes" ? opts.hermesProbe.baseUrl : opts.baseUrl || view.baseUrl
  if (!baseUrl || (spec.kind !== "hermes" && spec.kind !== "ollama" && view.status !== "available" && !opts.baseUrl)) {
    return fail("not_configured", `not_configured: ${spec.legacyId} adapter has no key or base URL in env`)
  }
  if (spec.kind === "ollama" && view.status !== "available" && !opts.baseUrl) {
    return fail("runtime_unreachable", `${spec.legacyId} is not reachable`)
  }
  const key = spec.kind === "ollama" ? null : spec.kind === "runpod" ? first(env, spec.keyEnv)?.value || null : first(env, spec.keyEnv)?.value || null
  if (spec.kind !== "ollama" && spec.kind !== "runpod" && spec.kind !== "hermes" && !key) {
    return fail("not_configured", `not_configured: ${spec.legacyId} adapter has no key or base URL in env`)
  }
  if (spec.kind === "hermes" && !clean(env.HERMES_API_KEY)) {
    return fail("not_configured", "not_configured: hermes-local exists, not enabled")
  }
  const hermesKey = spec.kind === "hermes" ? clean(env.HERMES_API_KEY) : key
  const model = String(opts.model || "").trim()
  if (!model) {
    return fail("model_required", "model_required: pass model or set the provider's model env (e.g. GROQ_OPS_MODEL). No default model is invented.", { endpoint: chatUrl(spec, baseUrl) })
  }
  const endpoint = chatUrl(spec, baseUrl)
  const headers = buildHeaders(spec, spec.kind === "hermes" ? hermesKey : key)
  const body = buildPayload(spec, model, Array.isArray(opts.messages) ? opts.messages : [], opts)
  if (opts.stream && !opts.postJson) {
    const ctrl = new AbortController()
    const timeoutMs = opts.timeoutMs ?? 30000
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    const onAbort = () => ctrl.abort()
    if (opts.signal) {
      if (opts.signal.aborted) ctrl.abort()
      else opts.signal.addEventListener("abort", onAbort, { once: true })
    }
    try {
      const fetchImpl = opts.fetchImpl || fetch
      const res = await fetchImpl(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal })
      if (!res.ok) {
        const errText = await res.text().catch(() => "")
        return fail("http_error", redact(errText).slice(0, 200) || `http ${res.status}`, { fetched: true, httpStatus: res.status, endpoint })
      }
      const streamed = await readTokenStream(res, spec.wire, opts.onToken, started)
      const ok = Boolean(streamed.text)
      return {
        ok,
        status: ok ? "completed" : "http_error",
        text: streamed.text,
        model,
        httpStatus: res.status,
        fetched: true,
        error: ok ? null : "http_error: response had no recognizable text field (no simulated completion)",
        endpoint,
        ttftMs: streamed.ttftMs,
        totalMs: Date.now() - started,
      }
    } catch (err) {
      const aborted = opts.signal?.aborted
      return fail(aborted ? "cancelled" : "error", aborted ? "cancelled" : redact(err?.message || err).slice(0, 200), { fetched: true, endpoint })
    } finally {
      clearTimeout(timer)
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort)
    }
  }
  const post = opts.postJson || ((url, h, b, timeoutMs) => defaultPost(url, h, b, timeoutMs, opts.signal))
  let result
  try {
    result = await post(endpoint, headers, body, opts.timeoutMs ?? 30000)
  } catch (err) {
    return fail("error", redact(err?.message || err).slice(0, 200), { fetched: true, endpoint })
  }
  if (result?.error === "cancelled" || opts.signal?.aborted) {
    return fail("cancelled", "cancelled", { fetched: Boolean(result), endpoint, httpStatus: result?.status ?? null })
  }
  if (result?.error === "timeout") {
    return fail("error", "timeout", { fetched: true, endpoint, httpStatus: result.status ?? null })
  }
  const text = result?.ok ? extractText(spec.wire, result.body) : ""
  if (!result?.ok) {
    return fail("http_error", redact(result?.error || "request failed"), { fetched: true, endpoint, httpStatus: result?.status ?? null })
  }
  return {
    ok: Boolean(text),
    status: text ? "completed" : "http_error",
    text: text || "",
    model,
    httpStatus: result.status ?? null,
    fetched: true,
    error: text ? null : "http_error: response had no recognizable text field (no simulated completion)",
    endpoint,
    ttftMs: null,
    totalMs: Date.now() - started,
  }
}

export function appendExecutionReceipt(receipt, env) {
  const dir = dataDirOverride || (env && clean(env.COMPUTE_FABRIC_DATA_DIR)) || path.join(process.cwd(), "local-data", "compute-fabric")
  mkdirSync(dir, { recursive: true })
  const row = { recordType: "execution", ...receipt }
  appendFileSync(path.join(dir, "route-log.jsonl"), `${JSON.stringify(row)}\n`, "utf8")
  return row
}

export function newRequestId() {
  return randomUUID()
}
