/**
 * Companion AI — model router. General chat → default abliterated model; coding/design/dev → coder model.
 * Other providers/models plug in through the /api/harmonic gateway (provider ids: ollama, venice, xai, openai, groq,
 * gemini, pod:<rung>) — set COMPANION_PROVIDER_<LANE>=<provider> and COMPANION_MODEL_<LANE>=<model>.
 */
import { probeHermes, resolveProvider } from "@/lib/compute-fabric/providers"
import { resolveCompanionConfig } from "./config"

/** Fast/coder pick: NEX bench on G18 2026-11-29 = 90 tok/s at 76% GPU (vs 61 tok/s for the 14b default, 100% GPU). */
export const FAST_CODER_MODEL = "huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M"
export const DEFAULT_CODER_MODEL = "huihui_ai/qwen2.5-coder-abliterate:14b"
const CODE_RE = /\b(code|coding|bug|fix|refactor|function|typescript|tsx?|javascript|python|route|api|component|module|test|vitest|lint|build|compile|commit|git|diff|patch|repo|file|page\.tsx|endpoint|schema|css|tailwind|ui|ux|design system|implement|stack trace|error:)\b/i

export type Lane = "chat" | "dev"

export function laneFor(text: string, devMode = false): Lane {
  return devMode || CODE_RE.test(text) ? "dev" : "chat"
}

let tagsCache: { at: number; tags: string[] } | null = null
export async function ollamaTags(): Promise<string[]> {
  if (tagsCache && Date.now() - tagsCache.at < 60_000) return tagsCache.tags
  const base = resolveCompanionConfig().ollamaUrl.replace(/\/$/, "")
  try {
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(2500) })
    const j = (await r.json()) as { models?: Array<{ name: string }> }
    tagsCache = { at: Date.now(), tags: (j.models ?? []).map((m) => m.name) }
  } catch {
    tagsCache = { at: Date.now(), tags: [] }
  }
  return tagsCache.tags
}

export async function pickModel(lane: Lane, env: Record<string, string | undefined> = process.env): Promise<{ provider: string; model: string; reason: string }> {
  const cfg = resolveCompanionConfig(env)
  const up = lane.toUpperCase()
  const provider = env[`COMPANION_PROVIDER_${up}`]?.trim() || "ollama"
  const explicit = env[`COMPANION_MODEL_${up}`]?.trim()
  if (provider === "hermes" || provider === "hermes-local") {
    const probed = await probeHermes(env)
    if (!probed.ok) return { provider: "hermes-local", model: "", reason: "hermes-local exists, not enabled" }
    return { provider: "hermes-local", model: explicit || probed.models[0] || "", reason: "hermes-local live probe" }
  }
  if (provider !== "ollama" && provider !== "ladder") {
    const resolved = resolveProvider(provider, env)
    if (!resolved || resolved.status !== "available") {
      return { provider, model: explicit || "", reason: `${provider} is unavailable until its env is set; not falling back` }
    }
    if (resolved.billing === "metered") return { provider, model: explicit || "", reason: `pinned ${resolved.id}` }
  }
  if (explicit) return { provider, model: explicit, reason: `COMPANION_MODEL_${up}` }
  if (lane === "dev") {
    const wanted = [env.COMPANION_CODER_MODEL?.trim(), FAST_CODER_MODEL, DEFAULT_CODER_MODEL].filter(Boolean) as string[]
    const tags = await ollamaTags()
    const coder = wanted.find((m) => tags.includes(m))
    if (coder) return { provider, model: coder, reason: coder === FAST_CODER_MODEL ? "fast/coder abliterated MoE (installed; 90 tok/s NEX bench)" : "coder model (installed)" }
    return { provider, model: cfg.model, reason: `no coder model installed (${wanted.join(", ")}) — using default` }
  }
  return { provider, model: cfg.model, reason: "default companion model" }
}
