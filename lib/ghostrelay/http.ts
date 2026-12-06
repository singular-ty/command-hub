/**
 * Real HTTP adapters for configured remote providers.
 * Enabled only when the provider's env key is set; otherwise not_configured.
 * PRIVATE-tagged context and local-only privacy never produce a network call.
 * Key values are never logged or returned. No simulated completions.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { PrivacyPolicy } from "@/lib/compute-fabric/types"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import { hasPrivateTag, isPrivateLocked } from "./classes"
import type { GhostRelayRouteRequest, RouteClass } from "./types"

export type HttpAdapterKind = "groq" | "anthropic" | "openrouter" | "openai-compatible" | "openai" | "xai" | "venice"

export interface GhostRelayHttpRequest {
  provider: HttpAdapterKind
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>
  model?: string
  privacy: PrivacyPolicy
  routeClass?: RouteClass
  contextTags?: string[]
}

export interface GhostRelayHttpResult {
  ok: boolean
  status: "completed" | "not_configured" | "policy_denied" | "http_error" | "model_required"
  provider: HttpAdapterKind
  model: string | null
  text: string | null
  httpStatus: number | null
  fetched: boolean
  error: string | null
  endpoint: string | null
}

const DEFAULTS: Record<HttpAdapterKind, { urlEnv: string[]; keyEnv: string[]; defaultBase: string; path: string }> = {
  groq: {
    urlEnv: ["GROQ_BASE_URL"],
    keyEnv: ["GROQ_API_KEY", "AI_GROQ_API_KEY"],
    defaultBase: "https://api.groq.com/openai/v1",
    path: "/chat/completions",
  },
  anthropic: {
    urlEnv: ["ANTHROPIC_BASE_URL"],
    keyEnv: ["ANTHROPIC_API_KEY"],
    defaultBase: "https://api.anthropic.com",
    path: "/v1/messages",
  },
  openrouter: {
    urlEnv: ["OPENROUTER_BASE_URL"],
    keyEnv: ["OPENROUTER_API_KEY"],
    defaultBase: "https://openrouter.ai/api/v1",
    path: "/chat/completions",
  },
  openai: {
    urlEnv: ["OPENAI_BASE_URL"],
    keyEnv: ["OPENAI_API_KEY"],
    defaultBase: "https://api.openai.com/v1",
    path: "/chat/completions",
  },
  xai: {
    urlEnv: ["XAI_BASE_URL"],
    keyEnv: ["XAI_API_KEY"],
    defaultBase: "https://api.x.ai/v1",
    path: "/chat/completions",
  },
  venice: {
    urlEnv: ["VENICE_API_URL"],
    keyEnv: ["VENICE_API_KEY"],
    defaultBase: "https://api.venice.ai/api/v1",
    path: "/chat/completions",
  },
  "openai-compatible": {
    urlEnv: ["COMPUTE_OPENAI_BASE_URL"],
    keyEnv: ["COMPUTE_OPENAI_API_KEY", "OPENAI_API_KEY"],
    defaultBase: "",
    path: "/chat/completions",
  },
}

function envOf(hooks?: ProbeHooks) {
  return hooks?.env ?? process.env
}

function firstPresent(env: Record<string, string | undefined>, names: string[]): { name: string; value: string } | null {
  for (const name of names) {
    const v = env[name]?.trim()
    if (v && !v.includes("placeholder")) return { name, value: v }
  }
  return null
}

export function httpAdapterConfig(
  provider: HttpAdapterKind,
  hooks?: ProbeHooks,
): { configured: boolean; baseUrl: string | null; keyEnvName: string | null; key: string | null; url: string | null } {
  const env = envOf(hooks)
  const spec = DEFAULTS[provider]
  const key = firstPresent(env, spec.keyEnv)
  const urlOverride = firstPresent(env, spec.urlEnv)
  const base = (urlOverride?.value || spec.defaultBase).replace(/\/+$/, "")
  if (provider === "openai-compatible" && !urlOverride) {
    return { configured: false, baseUrl: null, keyEnvName: key?.name ?? spec.keyEnv[0], key: null, url: null }
  }
  const configured = Boolean(key) && Boolean(base)
  const url = configured ? `${base}${spec.path}` : null
  return {
    configured,
    baseUrl: configured ? base : null,
    keyEnvName: key?.name ?? spec.keyEnv[0],
    key: configured ? key!.value : null,
    url,
  }
}

export function remoteDispatchAllowed(req: Pick<GhostRelayHttpRequest, "privacy" | "routeClass" | "contextTags">): {
  allowed: boolean
  reason: string
} {
  const asRoute: GhostRelayRouteRequest = {
    privacy: req.privacy,
    routeClass: req.routeClass,
    contextTags: req.contextTags,
  }
  if (isPrivateLocked(asRoute) || hasPrivateTag(req.contextTags) || req.privacy === "local-only") {
    return { allowed: false, reason: "policy_denied: PRIVATE-tagged or local-only context never leaves local" }
  }
  if (req.privacy !== "remote-ok") {
    return { allowed: false, reason: "policy_denied: remote HTTP dispatch requires privacy=remote-ok" }
  }
  return { allowed: true, reason: "" }
}

function extractText(provider: HttpAdapterKind, body: unknown): string | null {
  if (!body || typeof body !== "object") return null
  const rec = body as Record<string, unknown>
  if (provider === "anthropic") {
    const content = rec.content
    if (Array.isArray(content)) {
      const texts = content
        .map((p) => (p && typeof p === "object" && (p as { type?: string; text?: string }).type === "text" ? (p as { text?: string }).text : null))
        .filter((t): t is string => typeof t === "string")
      return texts.length ? texts.join("") : null
    }
    return null
  }
  const choices = rec.choices
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const msg = (choices[0] as { message?: { content?: unknown } }).message
    if (msg && typeof msg.content === "string") return msg.content
  }
  return null
}

export async function ghostRelayHttpComplete(
  req: GhostRelayHttpRequest,
  hooks?: ProbeHooks,
): Promise<GhostRelayHttpResult> {
  const gate = remoteDispatchAllowed(req)
  if (!gate.allowed) {
    return {
      ok: false,
      status: "policy_denied",
      provider: req.provider,
      model: req.model ?? null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: gate.reason,
      endpoint: null,
    }
  }

  const cfg = httpAdapterConfig(req.provider, hooks)
  if (!cfg.configured || !cfg.url || !cfg.key) {
    return {
      ok: false,
      status: "not_configured",
      provider: req.provider,
      model: req.model ?? null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: `not_configured: ${req.provider} adapter has no key or base URL in env`,
      endpoint: null,
    }
  }

  const model =
    req.model?.trim() ||
    (req.provider === "groq" ? envOf(hooks).GROQ_OPS_MODEL?.trim() : undefined) ||
    (req.provider === "anthropic" ? envOf(hooks).ANTHROPIC_MODEL?.trim() : undefined) ||
    (req.provider === "openrouter" ? envOf(hooks).OPENROUTER_MODEL?.trim() : undefined) ||
    (req.provider === "xai" ? envOf(hooks).XAI_OPS_MODEL?.trim() : undefined) ||
    (req.provider === "venice" ? envOf(hooks).VENICE_OPS_MODEL?.trim() : undefined) ||
    (req.provider === "openai" || req.provider === "openai-compatible"
      ? envOf(hooks).OPENAI_OPS_MODEL?.trim() || envOf(hooks).COMPUTE_OPENAI_MODEL?.trim()
      : undefined) ||
    ""
  if (!model) {
    return {
      ok: false,
      status: "model_required",
      provider: req.provider,
      model: null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: "model_required: pass model or set the provider's model env (e.g. GROQ_OPS_MODEL). No default model is invented.",
      endpoint: cfg.url,
    }
  }

  const headers: Record<string, string> = { "content-type": "application/json" }
  let body: Record<string, unknown>
  if (req.provider === "anthropic") {
    headers["x-api-key"] = cfg.key
    headers["anthropic-version"] = "2023-06-01"
    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n")
    body = {
      model,
      max_tokens: 512,
      messages: req.messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content })),
    }
    if (system) body.system = system
  } else {
    headers.authorization = `Bearer ${cfg.key}`
    body = { model, messages: req.messages }
  }

  const { defaultPostJson } = await import("@/lib/compute-fabric/runpod")
  const post = hooks?.postJson ?? defaultPostJson
  const fetched = await post(cfg.url, headers, body, 30_000)

  const text = fetched.ok ? extractText(req.provider, fetched.body) : null
  return {
    ok: Boolean(fetched.ok && text != null),
    status: fetched.ok && text != null ? "completed" : "http_error",
    provider: req.provider,
    model,
    text,
    httpStatus: fetched.status,
    fetched: true,
    error: fetched.ok
      ? text != null
        ? null
        : "http_error: response had no recognizable text field (no simulated completion)"
      : fetched.error || `http ${fetched.status}`,
    endpoint: cfg.url,
  }
}
