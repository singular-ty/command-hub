/**
 * Embedders for meaning-based pool matching.
 *  - ollama:<model>          real model embeddings via local Ollama /api/embed (nomic-embed-text default)
 *  - local-hashed-ngram-v1   deterministic offline fallback: hashed word + char-trigram bag (lib/llm localEmbed),
 *                            L2-normalised, 256 dims. This is LEXICAL similarity, not semantic understanding —
 *                            it is labelled as such everywhere it surfaces.
 * The Kotlin engine implements the identical local algorithm (ty.brain.LocalEmbed) — see tests/brain-hemisphere-*.
 */
import { localEmbed as llmLocalEmbed, cosine as llmCosine } from "@/lib/llm"

export type Embedder = {
  id: string
  kind: "model" | "local"
  label: string
  /** Default similarity threshold for a SYMBOLIC_FAST semantic hit with this embedder. */
  threshold: number
  embed(texts: string[]): Promise<number[][]>
}

export const LOCAL_EMBEDDER_ID = "local-hashed-ngram-v1"

export function localEmbed(text: string): number[] {
  return llmLocalEmbed(text)
}

export function cosine(a: number[], b: number[]): number {
  return llmCosine(a, b)
}

function envNum(k: string): number | null {
  const v = process.env[k]?.trim()
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export const localEmbedder: Embedder = {
  id: LOCAL_EMBEDDER_ID,
  kind: "local",
  label: "Local hashed word+char-trigram vectors (lexical, offline)",
  threshold: envNum("BRAIN_SIM_THRESHOLD_LOCAL") ?? 0.72,
  async embed(texts) {
    return texts.map((t) => localEmbed(t))
  },
}

export function ollamaBase(): string {
  return process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434"
}

export async function ollamaTags(timeoutMs = 1200): Promise<string[] | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(`${ollamaBase()}/api/tags`, { signal: ctrl.signal })
    if (!r.ok) return null
    const j = (await r.json()) as { models?: Array<{ name: string }> }
    return (j.models || []).map((m) => m.name)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export function makeOllamaEmbedder(model: string): Embedder {
  return {
    id: `ollama:${model}`,
    kind: "model",
    label: `Ollama embeddings (${model})`,
    threshold: envNum("BRAIN_SIM_THRESHOLD_MODEL") ?? 0.8,
    async embed(texts) {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 30_000)
      try {
        const r = await fetch(`${ollamaBase()}/api/embed`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, input: texts }),
          signal: ctrl.signal,
        })
        if (!r.ok) throw new Error(`ollama embed HTTP ${r.status}`)
        const j = (await r.json()) as { embeddings?: number[][] }
        if (!Array.isArray(j.embeddings) || j.embeddings.length !== texts.length) throw new Error("ollama embed: bad shape")
        return j.embeddings
      } finally {
        clearTimeout(t)
      }
    },
  }
}

/**
 * Pick the embedder: BRAIN_EMBEDDER=auto|ollama|local (default auto).
 * auto → Ollama embedding model if Ollama is up AND the model is pulled, else local.
 * Cloud embeddings are deliberately not used here (telemetry-off / local-first).
 */
export async function pickEmbedder(): Promise<{ embedder: Embedder; reason: string }> {
  const want = (process.env.BRAIN_EMBEDDER || "auto").trim().toLowerCase()
  if (want === "local") return { embedder: localEmbedder, reason: "BRAIN_EMBEDDER=local" }
  const model = process.env.BRAIN_EMBED_MODEL?.trim() || process.env.OLLAMA_EMBED_MODEL?.trim() || "nomic-embed-text"
  const tags = await ollamaTags()
  if (!tags) return { embedder: localEmbedder, reason: "ollama_unreachable→local" }
  const has = tags.some((n) => n === model || n.startsWith(`${model}:`))
  if (!has) return { embedder: localEmbedder, reason: `ollama_up_but_${model}_not_pulled→local` }
  return { embedder: makeOllamaEmbedder(model), reason: "ollama_embed_model_present" }
}
