/**
 * Execute one routed model call. The policy hook runs inside decideRoute.
 * A frozen, deny, or needs-approval verdict never reaches the network.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { dispatchChat, probeHermes } from "./engine.mjs"
import { listModels } from "./models"
import { decideRoute, type RouteRequest } from "./policy"
import { recordReceipt, recordRoute, type ExecutionReceipt, type PolicyVerdict } from "./route-log"
import { runPodChat, runPodStatus } from "./runpod"
import type { ProbeHooks } from "./probe"
import type { ModelCapability, ModelRecord, PrivacyPolicy, RouteDecision } from "./types"

export interface ExecuteRequest {
  messages: Array<{ role: string; content: string }>
  privacy: PrivacyPolicy
  capability?: ModelCapability
  model?: string
  /** Pin one provider. No substitution and no billing switch. */
  providerId?: string
  requestId?: string
  callerId?: string
  contextTags?: string[]
  routeClass?: RouteRequest["routeClass"]
  stream?: boolean
  signal?: AbortSignal
  timeoutMs?: number
  maxTokens?: number
  temperature?: number
  onToken?: (text: string) => void
  fetchImpl?: typeof fetch
  models?: ModelRecord[]
}

export interface ExecuteResult {
  ok: boolean
  text: string
  error: string | null
  fetched: boolean
  httpStatus: number | null
  endpoint: string | null
  decision: RouteDecision
  receipt: ExecutionReceipt
}

function verdictOf(decision: RouteDecision): PolicyVerdict {
  if (decision.reason.startsWith("frozen:")) return "frozen"
  if (decision.reason.startsWith("needs-approval:")) return "needs-approval"
  if (decision.outcome === "policy_denied") return "deny"
  return "allow"
}

function localityOf(decision: RouteDecision): "local" | "remote" | null {
  const t = decision.chosenTarget
  if (!t) return null
  if (t.providerId === "ollama-local" || t.providerId === "hermes-local") return "local"
  if (t.runtime === "ollama" || t.runtime === "lmstudio" || t.runtime === "llamacpp" || t.runtime === "vllm") return "local"
  return "remote"
}

export async function executeRouted(req: ExecuteRequest, hooks?: ProbeHooks): Promise<ExecuteResult> {
  const started = Date.now()
  const env = hooks?.env ?? process.env
  const now = hooks?.now ? hooks.now() : started
  const providerId = req.providerId
  const hermesProbe =
    providerId === "hermes-local" || providerId === "hermes" ? await probeHermes(env, req.fetchImpl) : undefined
  const remotePin = Boolean(providerId) && providerId !== "ollama" && providerId !== "ollama-local" && providerId !== "hermes" && providerId !== "hermes-local"
  const models = req.models ?? (remotePin ? [] : await listModels(hooks))
  const decision = await decideRoute(
    {
      capability: req.capability ?? "text",
      privacy: req.privacy,
      modelPreference: req.model,
      requestId: req.requestId,
      callerId: req.callerId ?? "compute-fabric",
      providerId,
      contextTags: req.contextTags,
      routeClass: req.routeClass,
      hermesProbe: hermesProbe ? { ok: hermesProbe.ok, baseUrl: hermesProbe.baseUrl } : undefined,
    },
    models,
    runPodStatus(hooks),
    now,
    undefined,
    env,
  )
  const verdict = verdictOf(decision)

  const finish = (partial: {
    outcome: ExecutionReceipt["outcome"]
    text?: string
    error?: string | null
    fetched: boolean
    httpStatus?: number | null
    endpoint?: string | null
    ttftMs: number | null
    model?: string | null
    providerId?: string | null
    nodeId?: string | null
    locality?: "local" | "remote" | null
    billing?: "unmetered" | "metered" | null
  }): ExecuteResult => {
    const receipt: ExecutionReceipt = {
      recordType: "execution",
      at: now,
      requestId: decision.requestId,
      callerId: req.callerId ?? "compute-fabric",
      providerId: partial.providerId ?? decision.chosenTarget?.providerId ?? providerId ?? null,
      model: partial.model ?? decision.chosenTarget?.model ?? req.model ?? null,
      nodeId: partial.nodeId ?? decision.chosenTarget?.nodeId ?? null,
      privacy: decision.privacy,
      classification: decision.reason.includes("PRIVATE") ? "private" : decision.privacy,
      locality: partial.locality ?? localityOf(decision),
      billing: partial.billing ?? (partial.locality === "local" || localityOf(decision) === "local" ? "unmetered" : partial.locality === "remote" || localityOf(decision) === "remote" ? "metered" : null),
      verdict,
      ttftMs: partial.ttftMs,
      totalMs: Date.now() - started,
      outcome: partial.outcome,
      streamed: Boolean(req.stream && partial.ttftMs != null),
    }
    recordRoute(decision, env)
    recordReceipt(receipt, env)
    return {
      ok: partial.outcome === "completed" && Boolean(partial.text),
      text: partial.text ?? "",
      error: partial.error ?? null,
      fetched: partial.fetched,
      httpStatus: partial.httpStatus ?? null,
      endpoint: partial.endpoint ?? null,
      decision,
      receipt,
    }
  }

  const target = decision.chosenTarget
  if (decision.reason.startsWith("policy hook ")) {
    return finish({ outcome: "denied", fetched: false, error: decision.reason, ttftMs: null })
  }
  if (verdict !== "allow" || !target || (decision.outcome !== "routed_local" && decision.outcome !== "routed_remote")) {
    const outcome: ExecutionReceipt["outcome"] =
      verdict === "frozen" ? "frozen" : verdict === "needs-approval" ? "needs-approval" : decision.outcome === "not_configured" ? "not_configured" : decision.outcome === "runtime_unreachable" ? "runtime_unreachable" : "policy_denied"
    return finish({ outcome, fetched: false, error: decision.reason, ttftMs: null })
  }
  if (target.providerId === "runpod" || target.runtime === "runpod") {
    const chat = await runPodChat({ messages: req.messages, model: target.model ?? undefined, temperature: req.temperature, maxTokens: req.maxTokens, timeoutMs: req.timeoutMs }, hooks)
    return finish({
      outcome: chat.ok ? "completed" : chat.status === "not_configured" ? "not_configured" : "error",
      text: chat.text,
      error: chat.error ?? null,
      fetched: chat.status !== "not_configured",
      httpStatus: chat.httpStatus ?? null,
      ttftMs: null,
      model: chat.model,
      providerId: "runpod",
      nodeId: target.nodeId,
      locality: "remote",
      billing: "metered",
    })
  }

  const dispatched = (await dispatchChat({
    providerId: target.providerId || target.runtime,
    env,
    baseUrl: target.baseUrl,
    model: target.model,
    messages: req.messages,
    stream: req.stream,
    signal: req.signal,
    timeoutMs: req.timeoutMs,
    maxTokens: req.maxTokens,
    temperature: req.temperature,
    onToken: req.onToken,
    fetchImpl: req.fetchImpl,
    postJson: hooks?.postJson,
    startedAt: started,
    hermesProbe: hermesProbe?.ok ? { ok: true, baseUrl: hermesProbe.baseUrl } : undefined,
    ollama: target.runtime === "ollama" ? { reachable: true, baseUrl: target.baseUrl } : undefined,
  })) as {
    ok: boolean
    status: string
    text: string
    model: string | null
    httpStatus: number | null
    fetched: boolean
    error: string | null
    endpoint: string | null
    ttftMs: number | null
  }

  const outcome: ExecutionReceipt["outcome"] =
    dispatched.status === "completed" ? "completed" : dispatched.status === "cancelled" ? "cancelled" : dispatched.status === "model_required" ? "model_required" : dispatched.status === "not_configured" ? "not_configured" : dispatched.status === "runtime_unreachable" ? "runtime_unreachable" : "error"
  return finish({
    outcome,
    text: dispatched.text,
    error: dispatched.error,
    fetched: dispatched.fetched,
    httpStatus: dispatched.httpStatus,
    endpoint: dispatched.endpoint,
    ttftMs: req.stream ? dispatched.ttftMs : null,
    model: dispatched.model,
    providerId: target.providerId ?? null,
    nodeId: target.nodeId,
    locality: localityOf(decision),
    billing: localityOf(decision) === "local" ? "unmetered" : "metered",
  })
}
