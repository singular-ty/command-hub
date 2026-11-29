/**
 * Free/cheap AI overflow ladder (G18, 2026-11-29).
 *
 * Strict local-first chain. Each turn walks the rungs in order and stops at the first one that
 * answers:
 *   R0 local-ollama   OLLAMA_BASE_URL / LOCAL_LLM_BASE_URL (your 5080)        tier: free
 *   R1 runpod-tunnel  RUNPOD_OLLAMA_URL — a pod's Ollama reached ONLY over ssh -L / Tailscale
 *                     (private/loopback/tailnet host required; public URLs are refused)
 *                     tier: existing-pod (or RUNPOD_TUNNEL_TIER=free|community|paid)
 *   R2 runpod-api     RUNPOD_ENDPOINT / _URL / _BASE_URL serverless endpoint  tier: paid on
 *                     *.runpod.* hosts → blocked by the spend gate unless the allow file approves
 *
 * No account rotation, no multi-account free-tier farming: one operator, one set of endpoints.
 * Never returns secret values (only presence flags).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { classifyTier, gateCall, isPrivateHost, readSpendGate, type CostTier, type SpendGateHooks, type SpendGateStatus } from "./spend-gate"

export type RungId = "local-ollama" | "runpod-tunnel" | "runpod-api"
export type RungState = "unconfigured" | "refused" | "blocked" | "up" | "down"

export interface Rung {
  id: RungId
  label: string
  order: number
  url: string | null
  envVar: string | null
  style: "ollama" | "openai"
  tier: CostTier
  configured: boolean
  /** set when config is rejected outright (e.g. public tunnel URL) */
  refusedReason?: string
  gate: { allowed: boolean; reason: string }
}

export interface RungProbe extends Rung {
  state: RungState
  latencyMs: number | null
  models: string[]
  error?: string
}

export interface LadderHooks extends SpendGateHooks {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

function strip(u: string): string {
  return u.trim().replace(/\/+$/, "")
}

function firstEnv(env: Record<string, string | undefined>, names: string[]): { name: string; value: string } | null {
  for (const n of names) {
    const v = env[n]?.trim()
    if (v) return { name: n, value: strip(v) }
  }
  return null
}

function hostOf(u: string): string | null {
  try {
    return new URL(u).hostname
  } catch {
    return null
  }
}

export function resolveRungs(hooks?: LadderHooks, gate?: SpendGateStatus): Rung[] {
  const env = hooks?.env ?? process.env
  const g = gate ?? readSpendGate(hooks)
  const rungs: Rung[] = []

  const local = firstEnv(env, ["OLLAMA_BASE_URL", "LOCAL_LLM_BASE_URL", "OLLAMA_URL"])
  const localUrl = local?.value ?? "http://127.0.0.1:11434"
  rungs.push({
    id: "local-ollama",
    label: "Local Ollama (this PC)",
    order: 0,
    url: localUrl,
    envVar: local?.name ?? null,
    style: "ollama",
    tier: "free",
    configured: true,
    gate: { allowed: true, reason: "allowed: local hardware" },
  })

  const tunnel = firstEnv(env, ["RUNPOD_OLLAMA_URL"])
  if (!tunnel) {
    rungs.push({
      id: "runpod-tunnel",
      label: "RunPod pod via private tunnel",
      order: 1,
      url: null,
      envVar: "RUNPOD_OLLAMA_URL",
      style: "ollama",
      tier: "existing-pod",
      configured: false,
      gate: { allowed: false, reason: "unconfigured: set RUNPOD_OLLAMA_URL after starting a tunnel (scripts/overflow/start-tunnel.ps1)" },
    })
  } else {
    const host = hostOf(tunnel.value)
    const isPrivate = host != null && isPrivateHost(host)
    const tier = classifyTier(tunnel.value, env.RUNPOD_TUNNEL_TIER)
    const decision = gateCall(tier, g)
    rungs.push({
      id: "runpod-tunnel",
      label: "RunPod pod via private tunnel",
      order: 1,
      url: tunnel.value,
      envVar: tunnel.name,
      style: "ollama",
      tier,
      configured: true,
      refusedReason: isPrivate
        ? undefined
        : "refused: RUNPOD_OLLAMA_URL must be loopback / host.docker.internal / LAN / tailnet (ssh -L or Tailscale). A public :11434 is never used.",
      gate: isPrivate ? decision : { allowed: false, reason: "refused: public tunnel URL" },
    })
  }

  const api = firstEnv(env, ["RUNPOD_ENDPOINT", "RUNPOD_ENDPOINT_URL", "RUNPOD_BASE_URL"])
  if (!api) {
    rungs.push({
      id: "runpod-api",
      label: "RunPod serverless endpoint",
      order: 2,
      url: null,
      envVar: "RUNPOD_ENDPOINT_URL",
      style: "openai",
      tier: "paid",
      configured: false,
      gate: { allowed: false, reason: "unconfigured: RUNPOD_ENDPOINT_URL unset (paid — needs spend gate approval too)" },
    })
  } else {
    const tier = classifyTier(api.value, env.RUNPOD_ENDPOINT_TIER)
    const style = (env.RUNPOD_API_STYLE || "openai").trim().toLowerCase() === "ollama" ? "ollama" : "openai"
    rungs.push({
      id: "runpod-api",
      label: "RunPod serverless endpoint",
      order: 2,
      url: api.value,
      envVar: api.name,
      style,
      tier,
      configured: true,
      gate: gateCall(tier, g),
    })
  }
  return rungs
}

async function timedFetch(f: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await f(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(t)
  }
}

function authHeaders(rung: Rung, env: Record<string, string | undefined>): Record<string, string> {
  const h: Record<string, string> = { accept: "application/json" }
  if (rung.id === "runpod-api") {
    const k = env.RUNPOD_API_KEY?.trim()
    if (k && !k.includes("placeholder")) h.authorization = `Bearer ${k}`
  }
  return h
}

/** Health probe. Never probes a blocked/refused/unconfigured rung (no request leaves the box). */
export async function probeRung(rung: Rung, hooks?: LadderHooks): Promise<RungProbe> {
  const env = hooks?.env ?? process.env
  if (!rung.configured || !rung.url) return { ...rung, state: "unconfigured", latencyMs: null, models: [] }
  if (rung.refusedReason) return { ...rung, state: "refused", latencyMs: null, models: [], error: rung.refusedReason }
  if (!rung.gate.allowed) return { ...rung, state: "blocked", latencyMs: null, models: [], error: rung.gate.reason }
  const f = hooks?.fetchImpl ?? fetch
  const path = rung.style === "ollama" ? "/api/tags" : "/v1/models"
  const started = Date.now()
  try {
    const res = await timedFetch(f, `${rung.url}${path}`, { headers: authHeaders(rung, env), cache: "no-store" }, hooks?.timeoutMs ?? 2500)
    const latencyMs = Date.now() - started
    if (!res.ok) return { ...rung, state: "down", latencyMs, models: [], error: `http ${res.status}` }
    const body = (await res.json().catch(() => ({}))) as { models?: Array<{ name?: string }>; data?: Array<{ id?: string }> }
    const models = Array.isArray(body.models)
      ? body.models.map((m) => String(m.name || "")).filter(Boolean)
      : Array.isArray(body.data)
        ? body.data.map((m) => String(m.id || "")).filter(Boolean)
        : []
    return { ...rung, state: "up", latencyMs, models }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ...rung, state: "down", latencyMs: Date.now() - started, models: [], error: /abort/i.test(msg) ? "timeout" : msg.slice(0, 200) }
  }
}

export interface LadderStatus {
  ok: true
  spendGate: SpendGateStatus
  rungs: RungProbe[]
  firstUp: RungId | null
  note: string
}

export async function ladderStatus(hooks?: LadderHooks): Promise<LadderStatus> {
  const gate = readSpendGate(hooks)
  const rungs = await Promise.all(resolveRungs(hooks, gate).map((r) => probeRung(r, hooks)))
  return {
    ok: true,
    spendGate: gate,
    rungs,
    firstUp: rungs.find((r) => r.state === "up")?.id ?? null,
    note: "Local-first. Tunnel rung needs a private URL (ssh -L / Tailscale). Paid rungs need local-data/spend-gate.allow with i-approve-spend. No multi-account rotation.",
  }
}

export interface LadderChatRequest {
  messages: Array<{ role: string; content: string }>
  model?: string
  /** start at this rung (skip earlier ones) — for testing overflow */
  startAt?: RungId
  maxTokens?: number
}

export interface LadderAttempt {
  rung: RungId
  outcome: "skipped" | "error" | "ok"
  reason: string
  latencyMs: number | null
}

export interface LadderChatResult {
  ok: boolean
  text: string
  rung: RungId | null
  model: string | null
  attempts: LadderAttempt[]
  error?: string
}

function pickModel(rung: RungProbe, requested?: string): string | null {
  if (requested) {
    const r = requested.toLowerCase()
    const hit = rung.models.find((m) => m.toLowerCase() === r || m.toLowerCase() === `${r}:latest` || m.toLowerCase().startsWith(`${r}:`))
    if (hit) return hit
    if (rung.models.length === 0) return requested
    return null
  }
  return rung.models.find((m) => !/embed|vision|vl\b|llava/i.test(m)) ?? rung.models[0] ?? null
}

export async function ladderChat(req: LadderChatRequest, hooks?: LadderHooks): Promise<LadderChatResult> {
  const env = hooks?.env ?? process.env
  const f = hooks?.fetchImpl ?? fetch
  const gate = readSpendGate(hooks)
  const all = resolveRungs(hooks, gate)
  const startIdx = req.startAt ? Math.max(0, all.findIndex((r) => r.id === req.startAt)) : 0
  const attempts: LadderAttempt[] = []
  for (const rung of all.slice(startIdx)) {
    const probe = await probeRung(rung, hooks)
    if (probe.state !== "up") {
      attempts.push({ rung: rung.id, outcome: "skipped", reason: probe.error || probe.state, latencyMs: probe.latencyMs })
      continue
    }
    // Explicit request wins; otherwise the hub's configured default for that rung, then auto-pick.
    const envDefault =
      rung.id === "local-ollama"
        ? env.LOCAL_LLM_MODEL?.trim() || env.OLLAMA_MODEL?.trim() || env.OLLAMA_OPS_MODEL?.trim()
        : env.RUNPOD_MODEL?.trim()
    const model = req.model
      ? pickModel(probe, req.model)
      : (envDefault && probe.models.length ? pickModel(probe, envDefault) : null) ?? pickModel(probe)
    if (!model) {
      attempts.push({ rung: rung.id, outcome: "skipped", reason: `model ${req.model} not present on this rung`, latencyMs: null })
      continue
    }
    const started = Date.now()
    try {
      const isOllama = rung.style === "ollama"
      const url = isOllama ? `${rung.url}/api/chat` : `${rung.url}/v1/chat/completions`
      const body = isOllama
        ? { model, messages: req.messages, stream: false, options: { num_predict: req.maxTokens ?? 256 } }
        : { model, messages: req.messages, max_tokens: req.maxTokens ?? 256 }
      const res = await timedFetch(
        f,
        url,
        { method: "POST", headers: { ...authHeaders(rung, env), "content-type": "application/json" }, body: JSON.stringify(body) },
        hooks?.timeoutMs ? hooks.timeoutMs * 40 : 180_000,
      )
      const latencyMs = Date.now() - started
      if (!res.ok) {
        attempts.push({ rung: rung.id, outcome: "error", reason: `http ${res.status}`, latencyMs })
        continue
      }
      const j = (await res.json().catch(() => ({}))) as {
        message?: { content?: string }
        choices?: Array<{ message?: { content?: string } }>
        model?: string
      }
      const text = j.message?.content ?? j.choices?.[0]?.message?.content ?? ""
      if (!text) {
        attempts.push({ rung: rung.id, outcome: "error", reason: "empty response", latencyMs })
        continue
      }
      attempts.push({ rung: rung.id, outcome: "ok", reason: `answered by ${model}`, latencyMs })
      return { ok: true, text, rung: rung.id, model: j.model || model, attempts }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      attempts.push({ rung: rung.id, outcome: "error", reason: /abort/i.test(msg) ? "timeout" : msg.slice(0, 200), latencyMs: Date.now() - started })
    }
  }
  return { ok: false, text: "", rung: null, model: null, attempts, error: "no rung answered (see attempts)" }
}
