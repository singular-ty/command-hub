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
import { executeRouted } from "@/lib/compute-fabric/execute"
import { adapterHttpConfig } from "@/lib/compute-fabric/engine.mjs"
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

function envOf(hooks?: ProbeHooks) {
  return hooks?.env ?? process.env
}

export function httpAdapterConfig(
  provider: HttpAdapterKind,
  hooks?: ProbeHooks,
): { configured: boolean; baseUrl: string | null; keyEnvName: string | null; key: string | null; url: string | null } {
  return adapterHttpConfig(provider, envOf(hooks))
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

const PROVIDER_ID: Record<HttpAdapterKind, string> = {
  groq: "groq",
  anthropic: "anthropic",
  openrouter: "openrouter",
  openai: "openai-api",
  xai: "xai",
  venice: "venice",
  "openai-compatible": "openai-compatible",
}

export async function ghostRelayHttpComplete(
  req: GhostRelayHttpRequest,
  hooks?: ProbeHooks,
): Promise<GhostRelayHttpResult> {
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
  const result = await executeRouted(
    {
      messages: req.messages,
      privacy: req.privacy,
      model: model || undefined,
      providerId: PROVIDER_ID[req.provider],
      callerId: "ghostrelay",
      contextTags: req.contextTags,
      routeClass: req.routeClass,
      capability: "text",
    },
    hooks,
  )
  const blocked = result.receipt.verdict !== "allow" || result.receipt.outcome === "policy_denied" || result.receipt.outcome === "frozen" || result.receipt.outcome === "needs-approval"
  if (blocked && !result.fetched) {
    return {
      ok: false,
      status: "policy_denied",
      provider: req.provider,
      model: req.model ?? null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: result.error,
      endpoint: null,
    }
  }
  if (result.receipt.outcome === "not_configured") {
    return {
      ok: false,
      status: "not_configured",
      provider: req.provider,
      model: req.model ?? null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: result.error ?? `not_configured: ${req.provider} adapter has no key or base URL in env`,
      endpoint: null,
    }
  }
  if (result.receipt.outcome === "model_required") {
    return {
      ok: false,
      status: "model_required",
      provider: req.provider,
      model: null,
      text: null,
      httpStatus: null,
      fetched: false,
      error: result.error,
      endpoint: result.endpoint,
    }
  }
  return {
    ok: result.ok,
    status: result.ok ? "completed" : "http_error",
    provider: req.provider,
    model: result.receipt.model,
    text: result.text || null,
    httpStatus: result.httpStatus,
    fetched: result.fetched,
    error: result.ok ? null : result.error,
    endpoint: result.endpoint,
  }
}
