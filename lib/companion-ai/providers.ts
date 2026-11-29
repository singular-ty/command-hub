/**
 * Companion AI — what the chat can actually talk to, from real checks only:
 *  - local Ollama: /api/tags (installed models + sizes), round-trip latency as the health signal
 *  - GB-80 overflow ladder: local Ollama → private tunnel → spend-gated paid rung (lib/overflow-ladder)
 *  - cloud providers behind the Harmonic gateway: listed only as "key present / no key" (names only, never values)
 */
import { listProviders } from "@/lib/compute-fabric/providers"
import { resolveCompanionConfig } from "./config"

export interface OllamaModel { name: string; sizeGB: number | null; params: string | null; quant: string | null; family: string | null }
export interface OllamaHealth { up: boolean; latencyMs: number | null; models: OllamaModel[]; error: string | null; checkedAt: number }

let cache: OllamaHealth | null = null

export async function ollamaHealth(opts: { fresh?: boolean; fetchImpl?: typeof fetch } = {}): Promise<OllamaHealth> {
  if (!opts.fresh && cache && Date.now() - cache.checkedAt < 5_000) return cache
  const f = opts.fetchImpl ?? fetch
  const base = resolveCompanionConfig().ollamaUrl.replace(/\/$/, "")
  const t0 = Date.now()
  try {
    const r = await f(`${base}/api/tags`, { signal: AbortSignal.timeout(3000), cache: "no-store" })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const j = (await r.json()) as { models?: Array<{ name: string; size?: number; details?: { parameter_size?: string; quantization_level?: string; family?: string } }> }
    cache = {
      up: true,
      latencyMs: Date.now() - t0,
      models: (j.models ?? []).map((m) => ({ name: m.name, sizeGB: m.size ? Math.round((m.size / 1e9) * 10) / 10 : null, params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null, family: m.details?.family ?? null })),
      error: null,
      checkedAt: Date.now(),
    }
  } catch (e) {
    cache = { up: false, latencyMs: null, models: [], error: String((e as Error)?.message ?? e).slice(0, 160), checkedAt: Date.now() }
  }
  return cache
}

export function cloudProviders(env: Record<string, string | undefined> = process.env) {
  const metered = listProviders(env)
    .filter((p) => p.billing === "metered")
    .map((p) => ({ id: p.legacyId, keyPresent: p.keyPresent, streaming: false }))
  if (!metered.some((p) => p.id === "gemini")) {
    metered.push({ id: "gemini", keyPresent: Boolean(env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim()), streaming: false })
  }
  return metered
}

/** Validate a model/provider pick from the UI. Returns an error string or null. */
export function validatePick(provider: string, model: string | undefined, installed: string[], env: Record<string, string | undefined> = process.env): string | null {
  if (provider === "ollama") {
    if (!model) return null
    return installed.includes(model) ? null : `model '${model}' is not installed in Ollama`
  }
  if (provider === "ladder") return null
  if (provider === "hermes" || provider === "hermes-local") {
    if (!env.HERMES_API_BASE_URL?.trim() || !env.HERMES_API_KEY?.trim()) return "hermes-local exists, not enabled"
    return null
  }
  const c = cloudProviders(env).find((p) => p.id === provider)
  if (!c) return `unknown provider '${provider}'`
  return c.keyPresent ? null : `${provider} has no API key in .env.local`
}
