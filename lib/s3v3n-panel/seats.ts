/**
 * S3v3n Panel of Experts — seat runners.
 *
 * Every seat either answers from a real source or returns an honest
 * `unavailable` status naming what it needs. Nothing is fabricated: there is no
 * mock seat, no invented confidence, no canned text.
 *
 *  generative seats
 *    ollama   local model picked by GhostRelay (route class PRIVATE, never leaves the box)
 *    axios    same local route, with the Axios persona prompt as the system message
 *    groq / xai / openai / venice
 *             GhostRelay HTTP adapters; not_configured until the key (and model env) is set;
 *             opt-in via includeOwnedCloud; PRIVATE-tagged context is refused before any call
 *  retrieval seats (return excerpts, not synthesis)
 *    twin-rag          operator-twin local index (lib/ai/operator-twin)
 *    ghostlight-vault  Ghostlight Vault HTTP client (lib/vault/client)
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { ghostRelayRoute } from "@/lib/ghostrelay/adapters"
import { ghostRelayHttpComplete, httpAdapterConfig, type HttpAdapterKind } from "@/lib/ghostrelay/http"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import { defaultPostJson } from "@/lib/compute-fabric/runpod"
import { getTwinStatus, searchTwin } from "@/lib/ai/operator-twin"
import { vaultSearch } from "@/lib/vault/client"
import { readPackDigest } from "@/lib/venice/characters"
import { resolveEnginesRoot } from "@/lib/engines/root"

export type PanelSeatId = "twin-rag" | "ollama" | "axios" | "ghostlight-vault" | "venice" | "groq" | "xai" | "openai"

export const PANEL_SEATS: PanelSeatId[] = ["twin-rag", "ollama", "axios", "ghostlight-vault", "venice", "groq", "xai", "openai"]
export const REMOTE_SEATS: PanelSeatId[] = ["venice", "groq", "xai", "openai"]
export const RETRIEVAL_SEATS: PanelSeatId[] = ["twin-rag", "ghostlight-vault"]

export type SeatStatus = "answered" | "unavailable" | "error"

export interface SeatOutcome {
  seat: PanelSeatId
  status: SeatStatus
  kind: "generative" | "retrieval"
  /** local = stayed on this box; remote = sent to a configured vendor with privacy=remote-ok. */
  locality: "local" | "remote"
  model: string | null
  text: string | null
  /** When unavailable: the exact thing the seat needs (env var, service, model). */
  needs: string | null
  detail: string
  latencyMs: number
  route?: { requestId: string; outcome: string; reason: string; runtime: string | null }
  hits?: number
}

export interface SeatRunContext {
  hooks?: ProbeHooks
  includeOwnedCloud: boolean
  /** Tags on the context; "private" blocks every remote seat. */
  contextTags?: string[]
  enginesRoot?: string
  maxTokens?: number
}

const ENGINES_ROOT_DEFAULT = resolveEnginesRoot()
const AXIOS_PROMPT_MAX = 6000

function base(seat: PanelSeatId, kind: SeatOutcome["kind"], locality: SeatOutcome["locality"]) {
  return { seat, kind, locality, model: null, text: null, needs: null, latencyMs: 0 } as const
}

function redact(s: string): string {
  return s
    .replace(/sk-[a-zA-Z0-9_-]{8,}/g, "[redacted]")
    .replace(/gsk_[a-zA-Z0-9_-]{8,}/g, "[redacted]")
    .replace(/xai-[a-zA-Z0-9_-]{8,}/gi, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
}

/** Axios persona system prompt: engines prompt if present, else the in-repo Venice pack digest. */
export function axiosPersonaPrompt(enginesRoot = ENGINES_ROOT_DEFAULT): { text: string; source: string; truncated: boolean } | null {
  const enginesPrompt = path.join(enginesRoot, "prompts", "axios.system.md")
  let text: string | null = null
  let source = ""
  if (fs.existsSync(enginesPrompt)) {
    text = fs.readFileSync(enginesPrompt, "utf8")
    source = enginesPrompt
  } else {
    const d = readPackDigest("axios-vedic")
    if (d.ok) {
      text = d.content
      source = `data/venice-characters/axios-vedic/${d.file}`
    }
  }
  if (!text || !text.trim()) return null
  const truncated = text.length > AXIOS_PROMPT_MAX
  return { text: truncated ? text.slice(0, AXIOS_PROMPT_MAX) : text, source, truncated }
}

/** Local generation through the GhostRelay PRIVATE route. */
async function localGenerate(
  seat: "ollama" | "axios",
  system: string | null,
  prompt: string,
  ctx: SeatRunContext,
): Promise<SeatOutcome> {
  const t0 = Date.now()
  const requestId = `panel-${seat}-${randomUUID()}`
  const { decision } = await ghostRelayRoute(
    {
      privacy: "local-only",
      routeClass: "private",
      capability: "text",
      contextTags: ["private"],
      requestId,
      // GB-77: honor the operator's configured local model instead of the first pulled tag.
      modelPreference: process.env.LOCAL_LLM_MODEL?.trim() || process.env.OLLAMA_OPS_MODEL?.trim() || undefined,
    },
    ctx.hooks,
  )
  const target = decision.chosenTarget
  const route = { requestId, outcome: decision.outcome, reason: decision.reason, runtime: target?.runtime ?? null }
  if (decision.outcome !== "routed_local" || !target?.model) {
    return {
      ...base(seat, "generative", "local"),
      status: "unavailable",
      needs: "a present local text model on a reachable runtime (Ollama at OLLAMA_BASE_URL or 127.0.0.1:11434)",
      detail: decision.reason,
      latencyMs: Date.now() - t0,
      route,
    }
  }
  const messages = [
    ...(system ? [{ role: "system", content: system }] : []),
    { role: "user", content: prompt },
  ]
  const post = ctx.hooks?.postJson ?? defaultPostJson
  const isOllama = target.runtime === "ollama"
  const url = isOllama ? `${target.baseUrl}/api/chat` : `${target.baseUrl}/v1/chat/completions`
  const body = isOllama
    ? { model: target.model, messages, stream: false, options: { num_predict: ctx.maxTokens ?? (Number(process.env.PANEL_MAX_TOKENS) || 400) } }
    : { model: target.model, messages, max_tokens: ctx.maxTokens ?? (Number(process.env.PANEL_MAX_TOKENS) || 400) }
  const res = await post(url, { "content-type": "application/json" }, body, 120_000)
  const b = res.body as { message?: { content?: string }; choices?: Array<{ message?: { content?: string } }> } | null
  const text = isOllama ? b?.message?.content : b?.choices?.[0]?.message?.content
  if (!res.ok || typeof text !== "string" || !text.trim()) {
    return {
      ...base(seat, "generative", "local"),
      status: "error",
      model: target.model,
      detail: res.ok ? "local runtime returned no text" : `local runtime ${res.error || `http ${res.status}`}`,
      latencyMs: Date.now() - t0,
      route,
    }
  }
  return {
    ...base(seat, "generative", "local"),
    status: "answered",
    model: `${target.runtime}:${target.model}`,
    text: redact(text).slice(0, 8000),
    detail: `GhostRelay ${decision.outcome} → ${target.nodeId}`,
    latencyMs: Date.now() - t0,
    route,
  }
}

const MODEL_ENV: Record<string, string> = {
  groq: "GROQ_OPS_MODEL",
  xai: "XAI_OPS_MODEL",
  openai: "OPENAI_OPS_MODEL",
  venice: "VENICE_OPS_MODEL",
}

async function remoteGenerate(seat: "groq" | "xai" | "openai" | "venice", prompt: string, ctx: SeatRunContext): Promise<SeatOutcome> {
  const t0 = Date.now()
  const provider = seat as HttpAdapterKind
  if (!ctx.includeOwnedCloud) {
    return {
      ...base(seat, "generative", "remote"),
      status: "unavailable",
      needs: "includeOwnedCloud:true (remote seats are opt-in per request)",
      detail: "remote seats were not requested",
    }
  }
  const r = await ghostRelayHttpComplete(
    { provider, privacy: "remote-ok", contextTags: ctx.contextTags, messages: [{ role: "user", content: prompt }] },
    ctx.hooks,
  )
  const latencyMs = Date.now() - t0
  if (r.status === "completed" && r.text) {
    return {
      ...base(seat, "generative", "remote"),
      status: "answered",
      model: `${seat}:${r.model}`,
      text: redact(r.text).slice(0, 8000),
      detail: `GhostRelay HTTP ${r.httpStatus}`,
      latencyMs,
    }
  }
  if (r.status === "not_configured") {
    const keyName = httpAdapterConfig(provider, ctx.hooks).keyEnvName
    return { ...base(seat, "generative", "remote"), status: "unavailable", needs: `${keyName} in the hub env`, detail: "not configured", latencyMs }
  }
  if (r.status === "model_required") {
    return { ...base(seat, "generative", "remote"), status: "unavailable", needs: `${MODEL_ENV[seat]} (no default model is invented)`, detail: "model not set", latencyMs }
  }
  if (r.status === "policy_denied") {
    return { ...base(seat, "generative", "remote"), status: "unavailable", needs: "context without PRIVATE tags (vault/twin context never leaves the box)", detail: r.error || "policy denied", latencyMs }
  }
  return { ...base(seat, "generative", "remote"), status: "error", detail: redact(r.error || "http error").slice(0, 200), latencyMs }
}

async function twinRetrieve(prompt: string): Promise<SeatOutcome> {
  const t0 = Date.now()
  try {
    const status = getTwinStatus()
    if (!status.indexed) {
      const roots = status.vaultRoots.filter((v) => v.exists).length
      return {
        ...base("twin-rag", "retrieval", "local"),
        status: "unavailable",
        needs: "a built Twin index — POST /api/ai/twin {action:\"refresh\"} with vault roots under HUB_VAULT_BASE",
        detail: `index not built (${roots}/${status.vaultRoots.length} vault roots exist)`,
        latencyMs: Date.now() - t0,
      }
    }
    const hits = searchTwin(prompt, 6)
    const text = hits.length
      ? hits.map((h, i) => `[${i + 1}] ${h.vault} · ${h.title} (lexical score ${h.score.toFixed(2)})\n${h.excerpt}`).join("\n\n")
      : "No matching chunks in the local Twin index."
    return {
      ...base("twin-rag", "retrieval", "local"),
      status: "answered",
      model: "operator-twin:lexical-index",
      text,
      detail: `${hits.length} hit(s) from ${status.meta?.chunks ?? 0} chunks`,
      latencyMs: Date.now() - t0,
      hits: hits.length,
    }
  } catch (err) {
    return { ...base("twin-rag", "retrieval", "local"), status: "error", detail: err instanceof Error ? err.message.slice(0, 160) : "twin error", latencyMs: Date.now() - t0 }
  }
}

async function ghostlightRetrieve(prompt: string): Promise<SeatOutcome> {
  const t0 = Date.now()
  const r = await vaultSearch({ query: prompt.slice(0, 200), limit: 5 })
  if (!r.ok) {
    const needs = /token/i.test(r.reason)
      ? "GHOSTLIGHT_VAULT_TOKEN (or GHOSTLIGHT_MCP_TOKEN) accepted by the vault"
      : /timed out/i.test(r.reason)
        ? "a Ghostlight Vault that answers within 12 s (it is reachable but timed out)"
        : "a running Ghostlight Vault at GHOSTLIGHT_VAULT_URL (default 127.0.0.1:8765)"
    return { ...base("ghostlight-vault", "retrieval", "local"), status: "unavailable", needs, detail: r.reason, latencyMs: Date.now() - t0 }
  }
  const text = r.hits.length
    ? r.hits.map((h, i) => `[${i + 1}] ${h.title || h.conversation_id} (${h.role || "?"}${h.create_time ? `, ${h.create_time}` : ""})\n${h.snip}`).join("\n\n")
    : "No matching messages in the Ghostlight Vault."
  return {
    ...base("ghostlight-vault", "retrieval", "local"),
    status: "answered",
    model: `ghostlight-vault:${r.backend || "fts"}`,
    text,
    detail: `${r.hits.length} hit(s)`,
    latencyMs: Date.now() - t0,
    hits: r.hits.length,
  }
}

export async function runSeat(seat: PanelSeatId, prompt: string, ctx: SeatRunContext): Promise<SeatOutcome> {
  switch (seat) {
    case "ollama":
      return localGenerate("ollama", null, prompt, ctx)
    case "axios": {
      const persona = axiosPersonaPrompt(ctx.enginesRoot)
      if (!persona) {
        return {
          ...base("axios", "generative", "local"),
          status: "unavailable",
          needs: "the Axios persona prompt (singular-ty-engines/prompts/axios.system.md or data/venice-characters/axios-vedic/system_digest.md)",
          detail: "persona prompt missing",
        }
      }
      const out = await localGenerate("axios", persona.text, prompt, ctx)
      return { ...out, detail: `${out.detail} · persona ${persona.source}${persona.truncated ? ` (first ${AXIOS_PROMPT_MAX} chars)` : ""}` }
    }
    case "twin-rag":
      return twinRetrieve(prompt)
    case "ghostlight-vault":
      return ghostlightRetrieve(prompt)
    case "groq":
    case "xai":
    case "openai":
    case "venice":
      return remoteGenerate(seat, prompt, ctx)
  }
}

export function isPanelSeat(x: unknown): x is PanelSeatId {
  return typeof x === "string" && (PANEL_SEATS as string[]).includes(x)
}
