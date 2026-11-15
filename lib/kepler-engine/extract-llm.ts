/**
 * Local-model entity extraction through the hub's model path (lib/llm → local Ollama only).
 * Output is INFERRED evidence, method `llm:ollama:<model>`, confidence null.
 * Grounding guard: a model-proposed name is kept only if it appears verbatim
 * (case-insensitive) in the record text; everything else is dropped and counted.
 * If no local model is reachable the state says so — nothing is substituted.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { RawMention } from "./extract-rules"
import { ENTITY_TYPES, type DatasetRecord, type EntityType } from "./types"

export type LlmState = "ok" | "model_unavailable" | "model_error" | "skipped"

export interface LlmExtraction {
  state: LlmState
  model: string | null
  perRecord: Map<number, RawMention[]>
  groundedKept: number
  ungroundedDropped: number
  error?: string
}

export type ChatFn = (opts: { model: string; system: string; prompt: string; timeoutMs: number }) => Promise<{ ok: boolean; text: string; error?: string }>
export type TagsFn = () => Promise<string[] | null>

const NON_TEXT = /embed|bge|minilm|e5-|moondream|llava|vision|minicpm-v|clip/i

export function chooseTextModel(tags: string[], preferred = process.env.KEPLER_OLLAMA_MODEL?.trim()): string | null {
  if (preferred) {
    const hit = tags.find((t) => t === preferred || t === `${preferred}:latest` || t.startsWith(`${preferred}:`))
    if (hit) return hit
  }
  return tags.find((t) => !NON_TEXT.test(t)) ?? null
}

export const EXTRACT_SYSTEM =
  "You extract named entities. Reply with ONLY a JSON object: " +
  '{"entities":[{"name":"<exact text span>","type":"person|organization|location|patent|technology|program"}]}. ' +
  "Copy names exactly as they appear in the text. Do not add entities that are not in the text."

export function parseLlmEntities(text: string): Array<{ name: string; type: EntityType }> {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return []
  try {
    const j = JSON.parse(m[0]) as { entities?: Array<{ name?: unknown; type?: unknown }> }
    return (j.entities ?? [])
      .filter((e) => typeof e?.name === "string" && typeof e?.type === "string")
      .map((e) => ({ name: String(e.name).trim(), type: String(e.type).toLowerCase() as EntityType }))
      .filter((e) => e.name.length > 1 && ENTITY_TYPES.includes(e.type))
  } catch {
    return []
  }
}

async function defaultTags(): Promise<string[] | null> {
  const { ollamaTags } = await import("@/lib/brain-hemisphere/embedder")
  return ollamaTags(1500)
}

async function defaultChat(o: { model: string; system: string; prompt: string; timeoutMs: number }) {
  const { chat } = await import("@/lib/llm")
  const r = await chat({ provider: "ollama", strictProvider: true, model: o.model, system: o.system, messages: [{ role: "user", content: o.prompt }], temperature: 0, timeoutMs: o.timeoutMs })
  return { ok: r.ok, text: r.text || "", error: r.error }
}

export async function extractWithLocalModel(
  records: DatasetRecord[],
  opts: { chat?: ChatFn; tags?: TagsFn; maxRecords?: number; maxChars?: number; timeoutMs?: number } = {},
): Promise<LlmExtraction> {
  const tags = await (opts.tags ?? defaultTags)()
  const perRecord = new Map<number, RawMention[]>()
  if (!tags) return { state: "model_unavailable", model: null, perRecord, groundedKept: 0, ungroundedDropped: 0, error: "ollama_unreachable" }
  const model = chooseTextModel(tags)
  if (!model) return { state: "model_unavailable", model: null, perRecord, groundedKept: 0, ungroundedDropped: 0, error: "no_text_model_pulled" }
  const chat = opts.chat ?? defaultChat
  let kept = 0
  let dropped = 0
  let lastError: string | undefined
  let anyOk = false
  for (const rec of records.slice(0, opts.maxRecords ?? 25)) {
    const text = rec.text.slice(0, opts.maxChars ?? 1500)
    if (!text.trim()) continue
    const r = await chat({ model, system: EXTRACT_SYSTEM, prompt: text, timeoutMs: opts.timeoutMs ?? 60_000 })
    if (!r.ok) {
      lastError = r.error || "model_error"
      continue
    }
    anyOk = true
    const lower = text.toLowerCase()
    const out: RawMention[] = []
    for (const e of parseLlmEntities(r.text)) {
      if (!lower.includes(e.name.toLowerCase())) {
        dropped++
        continue
      }
      kept++
      out.push({ type: e.type, surface: e.name, method: `llm:ollama:${model}`, field: null, evidenceClass: "INFERRED" })
    }
    perRecord.set(rec.recordId, out)
  }
  return { state: anyOk ? "ok" : lastError ? "model_error" : "ok", model, perRecord, groundedKept: kept, ungroundedDropped: dropped, error: anyOk ? undefined : lastError }
}
