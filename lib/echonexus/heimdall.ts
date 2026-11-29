/**
 * Heimdall — the EchoNexus inference gateway, unified over what the hub already runs (extend, don't fork):
 *
 *   capability + privacy + resources  → GhostRelay local-first route (lib/ghostrelay, compute-fabric probe)
 *   role → model preference           → MODEL_REGISTRY.yaml (only models the live node reports)
 *   operator pods (tunnel, spend gate) → Harmonic PodRegistry (lib/harmonic/pods)
 *   free/cheap overflow               → GB-80 overflow ladder (lib/overflow-ladder: local → tunnel → paid, gated)
 *   cloud guests (keys present)        → Harmonic gateway providers (Venice/xAI/OpenAI/Gemini/Groq)
 *   execution                          → Harmonic gateway call() (glyph compile, spiral memory, anti-drift,
 *                                         return-to-self) for local/pod/cloud; ladderChat() for ladder rungs
 *
 * Rules: PRIVATE-tagged context or privacy=local-only never leaves the machine. Cloud/pod/ladder candidates are
 * listed with the exact reason they were skipped. Nothing is invented when every lane is down: ok:false + attempts.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import type { ModelCapability, PrivacyPolicy, RouteDecision } from "@/lib/compute-fabric/types"
import { loadModelRegistry, pickForRole, WORKER_ROLES, type ModelRegistry, type WorkerRole } from "./registry"

export type Lane = "local" | "pod" | "ladder" | "cloud"
export interface HeimdallRequest {
  role?: WorkerRole
  capability?: ModelCapability
  privacy?: PrivacyPolicy
  contextTags?: string[]
  /** explicit provider ("ollama", "venice", "xai", "pod:<id>", "ladder:<rung>") — still privacy-gated */
  provider?: string
  model?: string
  /** default true when privacy=remote-ok; set false to keep remote to pods/ladder only */
  allowCloud?: boolean
  requestId?: string
}
export interface Candidate {
  lane: Lane
  provider: string
  model: string | null
  costTier: "free" | "existing-pod" | "unknown" | "paid"
  leavesMachine: boolean
  ok: boolean
  reason: string
}
export interface HeimdallPlan {
  requestId: string
  role: WorkerRole
  capability: ModelCapability
  /** capability actually sent to GhostRelay (text when the registry names the role model) */
  relayCapability: ModelCapability
  privacy: PrivacyPolicy
  lockedPrivate: boolean
  registryPick: string | null
  candidates: Candidate[]
  chosen: Candidate | null
  ghostrelay: Pick<RouteDecision, "outcome" | "reason" | "chosenTarget"> | null
  labels: { hold: "HOLD_VYRNA_UNSYNC"; lattice_sync: false; router: "heimdall (ghostrelay + harmonic + overflow-ladder)" }
}

type PodView = { id: string; kind: string; costPerHourUsd: number | null; status: { reachable: boolean; models: string[]; detail?: string }; spend: { ok: boolean; reason: string } }
type RungView = { id: string; state: string; tier: string; gate: { allowed: boolean; reason: string }; models: string[]; refusedReason?: string }
type GatewayLike = {
  status(): Promise<{ providers: Array<{ id: string; keyPresent: boolean }>; pods: PodView[] }>
  call(input: { provider?: string; model?: string; prompt: string; system?: string; remember?: boolean; maxTokens?: number; timeoutMs?: number; returnToSelf?: boolean }): Promise<any>
}
export interface HeimdallDeps {
  registry: () => ModelRegistry
  ollamaModels: () => Promise<{ up: boolean; models: string[] }>
  route: (req: { privacy: PrivacyPolicy; capability: ModelCapability; modelPreference?: string; contextTags?: string[]; requestId?: string }) => Promise<{ decision: RouteDecision }>
  gateway: () => GatewayLike
  ladderStatus: () => Promise<{ rungs: RungView[] }>
  ladderChat: (req: { messages: Array<{ role: string; content: string }>; model?: string; startAt?: any; maxTokens?: number }) => Promise<{ ok: boolean; text: string; rung: string | null; model: string | null; attempts: unknown[]; error?: string }>
}

const ROLE_CAPABILITY: Record<WorkerRole, ModelCapability> = {
  REASON: "reasoning",
  CODE: "code",
  CHAT: "text",
  VISION: "vision",
  AUDIO: "speech-to-text",
  IMAGE: "image-generation",
  TRAIN: "text",
  EMBED: "embedding",
}
const CLOUD = ["venice", "xai", "openai", "gemini", "groq"]

export function roleFor(req: HeimdallRequest): WorkerRole {
  if (req.role && (WORKER_ROLES as readonly string[]).includes(req.role)) return req.role
  const c = req.capability
  if (c === "code") return "CODE"
  if (c === "reasoning") return "REASON"
  if (c === "vision" || c === "multimodal") return "VISION"
  if (c === "speech-to-text" || c === "audio-input") return "AUDIO"
  if (c === "image-generation") return "IMAGE"
  if (c === "embedding") return "EMBED"
  return "CHAT"
}

export function isLockedPrivate(req: HeimdallRequest): boolean {
  return (req.contextTags ?? []).some((t) => t.trim().toLowerCase() === "private")
}

let defaultDeps: HeimdallDeps | null = null
export async function getDefaultDeps(): Promise<HeimdallDeps> {
  if (defaultDeps) return defaultDeps
  const [{ ghostRelayRoute }, { getHarmonicGateway }, ladder, llm] = await Promise.all([
    import("@/lib/ghostrelay"),
    import("@/lib/harmonic/gateway"),
    import("@/lib/overflow-ladder"),
    import("@/lib/llm"),
  ])
  defaultDeps = {
    registry: () => loadModelRegistry(),
    ollamaModels: () => llm.probeOllama(4000),
    route: (r) => ghostRelayRoute({ privacy: r.privacy, capability: r.capability, modelPreference: r.modelPreference, contextTags: r.contextTags, requestId: r.requestId }),
    gateway: () => getHarmonicGateway() as unknown as GatewayLike,
    ladderStatus: () => ladder.ladderStatus() as any,
    ladderChat: (r) => ladder.ladderChat(r as any) as any,
  }
  return defaultDeps
}

export async function planRoute(req: HeimdallRequest, deps?: HeimdallDeps): Promise<HeimdallPlan> {
  const d = deps ?? (await getDefaultDeps())
  const requestId = req.requestId || `hd_${crypto.randomBytes(6).toString("hex")}`
  const role = roleFor(req)
  const capability = req.capability ?? ROLE_CAPABILITY[role]
  const lockedPrivate = isLockedPrivate(req)
  const privacy: PrivacyPolicy = lockedPrivate ? "local-only" : req.privacy === "remote-ok" ? "remote-ok" : "local-only"
  const remoteOk = privacy === "remote-ok"
  const allowCloud = remoteOk && req.allowCloud !== false
  const candidates: Candidate[] = []

  let reg: ModelRegistry | null = null
  try {
    reg = d.registry()
  } catch {
    reg = null
  }
  const probe = await d.ollamaModels().catch(() => ({ up: false, models: [] as string[] }))
  const registryPick = reg ? pickForRole(reg, role, probe.models) : null
  const explicitLocalModel = req.model && (!req.provider || req.provider === "ollama") ? req.model : undefined

  // GhostRelay tags capabilities from model-name heuristics (e.g. only "mixtral" ⇒ reasoning,
  // "*coder*" ⇒ code). When the operator registry names a probed-present model for the role, the
  // registry is the role authority, so the relay is asked for plain "text" with that preference.
  const relayCapability: ModelCapability =
    registryPick && !explicitLocalModel && (capability === "reasoning" || capability === "code") ? "text" : capability
  // 1) local (GhostRelay decides capability/resources; registry supplies the role preference)
  let ghostrelay: HeimdallPlan["ghostrelay"] = null
  try {
    const { decision } = await d.route({ privacy: "local-only", capability: relayCapability, modelPreference: explicitLocalModel ?? registryPick ?? undefined, contextTags: req.contextTags, requestId })
    ghostrelay = { outcome: decision.outcome, reason: decision.reason, chosenTarget: decision.chosenTarget }
    const model = decision.outcome === "routed_local" ? decision.chosenTarget?.model ?? null : null
    candidates.push({ lane: "local", provider: "ollama", model: model ?? registryPick, costTier: "free", leavesMachine: false, ok: decision.outcome === "routed_local" && Boolean(model), reason: decision.outcome === "routed_local" ? `ghostrelay:${decision.reason}` : `ghostrelay:${decision.outcome}:${decision.reason}` })
  } catch (e: any) {
    candidates.push({ lane: "local", provider: "ollama", model: registryPick, costTier: "free", leavesMachine: false, ok: probe.up && Boolean(registryPick), reason: probe.up && registryPick ? "registry pick (ghostrelay unavailable)" : `ghostrelay_error:${String(e?.message ?? e).slice(0, 80)}` })
  }

  // 2) operator pods (Harmonic PodRegistry: tunnel rule + spend gate)
  let status: Awaited<ReturnType<GatewayLike["status"]>> | null = null
  try {
    status = await d.gateway().status()
  } catch {
    status = null
  }
  for (const p of status?.pods ?? []) {
    if (p.id === "local-ollama") continue
    const model = req.model ?? p.status.models.find((m) => registryPick && m === registryPick) ?? p.status.models[0] ?? null
    let reason = !remoteOk ? (lockedPrivate ? "private_context_stays_local" : "privacy_local_only") : !p.spend.ok ? `spend_gate:${p.spend.reason}` : !p.status.reachable ? `unreachable:${p.status.detail ?? ""}` : !model ? "no_model_on_pod" : "pod reachable, gate ok"
    candidates.push({ lane: "pod", provider: `pod:${p.id}`, model, costTier: p.costPerHourUsd === 0 ? "free" : p.costPerHourUsd == null ? "unknown" : "paid", leavesMachine: true, ok: reason === "pod reachable, gate ok", reason })
  }

  // 3) GB-80 overflow ladder rungs beyond local
  try {
    const ls = await d.ladderStatus()
    for (const r of ls.rungs) {
      if (r.id === "local-ollama") continue
      const reason = !remoteOk ? (lockedPrivate ? "private_context_stays_local" : "privacy_local_only") : r.refusedReason ? `refused:${r.refusedReason}` : !r.gate.allowed ? `spend_gate:${r.gate.reason}` : r.state !== "up" ? `rung_${r.state}` : "rung up, gate ok"
      candidates.push({ lane: "ladder", provider: `ladder:${r.id}`, model: req.model ?? r.models[0] ?? null, costTier: r.tier === "free" ? "free" : r.tier === "existing-pod" ? "existing-pod" : r.tier === "paid" ? "paid" : "unknown", leavesMachine: true, ok: reason === "rung up, gate ok", reason })
    }
  } catch (e: any) {
    candidates.push({ lane: "ladder", provider: "ladder:*", model: null, costTier: "unknown", leavesMachine: true, ok: false, reason: `ladder_error:${String(e?.message ?? e).slice(0, 80)}` })
  }

  // 4) cloud guests (keys present only)
  for (const id of CLOUD) {
    const key = status?.providers.find((p) => p.id === id)?.keyPresent ?? false
    const reason = !remoteOk ? (lockedPrivate ? "private_context_stays_local" : "privacy_local_only") : !allowCloud ? "cloud_disallowed_by_request" : !key ? "no_api_key" : "key present"
    candidates.push({ lane: "cloud", provider: id, model: req.provider === id ? req.model ?? null : null, costTier: id === "groq" || id === "gemini" ? "free" : "paid", leavesMachine: true, ok: reason === "key present", reason })
  }

  // explicit provider first (never bypasses the gates above)
  if (req.provider) {
    const want = req.provider === "ollama" ? "ollama" : req.provider
    candidates.sort((a, b) => Number(b.provider === want) - Number(a.provider === want))
  }
  return {
    requestId,
    role,
    capability,
    relayCapability,
    privacy,
    lockedPrivate,
    registryPick,
    candidates,
    chosen: candidates.find((c) => c.ok) ?? null,
    ghostrelay,
    labels: { hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false, router: "heimdall (ghostrelay + harmonic + overflow-ladder)" },
  }
}

export interface HeimdallCallResult {
  ok: boolean
  text: string
  via: Candidate | null
  attempts: Array<{ provider: string; lane: Lane; ok: boolean; error?: string; ms: number }>
  plan: HeimdallPlan
  harmonic: { callId: string; antiDrift: string; memoryAdded: number } | null
  error?: string
}

export async function heimdallCall(
  req: HeimdallRequest & { prompt: string; system?: string; remember?: boolean; maxTokens?: number; timeoutMs?: number; maxAttempts?: number },
  deps?: HeimdallDeps,
): Promise<HeimdallCallResult> {
  const d = deps ?? (await getDefaultDeps())
  const plan = await planRoute(req, d)
  const attempts: HeimdallCallResult["attempts"] = []
  const usable = plan.candidates.filter((c) => c.ok).slice(0, Math.max(1, Math.min(req.maxAttempts ?? 3, 6)))
  for (const c of usable) {
    const t0 = Date.now()
    try {
      if (c.lane === "ladder") {
        const r = await d.ladderChat({ messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: req.prompt }], model: c.model ?? undefined, startAt: c.provider.slice("ladder:".length), maxTokens: req.maxTokens })
        attempts.push({ provider: c.provider, lane: c.lane, ok: r.ok, error: r.error, ms: Date.now() - t0 })
        if (r.ok) return { ok: true, text: r.text, via: { ...c, model: r.model ?? c.model }, attempts, plan, harmonic: null }
        continue
      }
      const r = await d.gateway().call({ provider: c.provider, model: c.model ?? undefined, prompt: req.prompt, system: req.system, remember: req.remember ?? true, maxTokens: req.maxTokens, timeoutMs: req.timeoutMs })
      attempts.push({ provider: c.provider, lane: c.lane, ok: Boolean(r?.ok), error: r?.error, ms: Date.now() - t0 })
      if (r?.ok) return { ok: true, text: String(r.text ?? ""), via: { ...c, model: r.model ?? c.model }, attempts, plan, harmonic: { callId: r.callId, antiDrift: r.antiDrift?.action ?? "n/a", memoryAdded: r.memory?.added ?? 0 } }
    } catch (e: any) {
      attempts.push({ provider: c.provider, lane: c.lane, ok: false, error: String(e?.message ?? e).slice(0, 160), ms: Date.now() - t0 })
    }
  }
  return { ok: false, text: "", via: null, attempts, plan, harmonic: null, error: usable.length ? "all_candidates_failed" : "no_usable_candidate" }
}
