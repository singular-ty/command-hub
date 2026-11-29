/**
 * Companion AI — model router. General chat → default abliterated model; coding/design/dev → coder model.
 * Other providers/models plug in through the /api/harmonic gateway (provider ids: ollama, venice, xai, openai, groq,
 * gemini, pod:<rung>) — set COMPANION_PROVIDER_<LANE>=<provider> and COMPANION_MODEL_<LANE>=<model>.
 */
import { resolveCompanionConfig } from "./config"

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
  if (explicit) return { provider, model: explicit, reason: `COMPANION_MODEL_${up}` }
  if (lane === "dev") {
    const coder = env.COMPANION_CODER_MODEL?.trim() || DEFAULT_CODER_MODEL
    const tags = await ollamaTags()
    if (tags.includes(coder)) return { provider, model: coder, reason: "coder model (installed)" }
    return { provider, model: cfg.model, reason: `coder model ${coder} not installed — using default` }
  }
  return { provider, model: cfg.model, reason: "default companion model" }
}
