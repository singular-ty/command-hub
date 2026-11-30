/** Shared client types for the Companion AI UI (shapes returned by GET /api/companion/ai). */
export type Grant = { mode: "off" | "ask" | "auto"; updatedAt: string | null; expiresAt: string | null }
export type Action = { id: string; tool: string; cap: string | null; args: Record<string, unknown>; why: string | null; status: string; reason?: string; result?: unknown }
export type LegacyMsg = { id: number; role: "operator" | "companion" | "system"; text: string; meta?: string; glyphs?: string; ok?: boolean }
export type Status = {
  ok: boolean
  auth: string
  config: { name: string; model: string; ollamaUp: boolean; installedModels: string[]; memory: { encrypted: boolean }; sandbox: { tokenPresent: boolean }; keys: Record<string, boolean> }
  models: { chat: { model: string; reason: string }; dev: { model: string; reason: string } }
  grants: Record<string, Grant>
  capabilities: Record<string, { label: string; destructive: boolean }>
  pending: Action[]
  recentActions: Action[]
  growth: Record<string, number | string>
  history: Array<{ at: number; role: string; text: string }>
  knowledge: { chunks: number; packs: Record<string, number>; retrieval: string; scrubReport: { ok?: boolean; totals?: { redactions: number } } | null }
  sandbox: { ok: boolean; detail: string; shells?: string[] }
  symtrain: { verifiedPack: string | null; testAccuracy: number | null; gate: string }
  addins: { bundle: string; addins: Array<{ id: string; name: string; status: string; installer: string | null; state: { installed: boolean; enabled: boolean; lastInstall?: { ok: boolean } } }> }
  threads: ThreadSummary[]
  cloud: Array<{ id: string; keyPresent: boolean; streaming: boolean }>
  curriculum: { lessons: number; latest: { firstTryPass: number; afterRetryPass: number; graded: number; lessons: number; finished: string; results: Array<{ id: string; first: { pass: boolean; detail: string }; retry?: { pass: boolean; detail: string } }> } | null; questions: Array<{ lesson: string; question: string }> }
}
export type ThreadSummary = { id: string; title: string; createdAt: number; updatedAt: number; count: number; preview: string }
export type ThreadMessage = { id: string; role: "user" | "assistant"; text: string; at: number; ok?: boolean; meta?: Record<string, unknown> }
export type Health = {
  ok: boolean
  ollama: { up: boolean; latencyMs: number | null; models: Array<{ name: string; sizeGB: number | null; params: string | null; quant: string | null; family: string | null }>; error: string | null; checkedAt: number }
  ladder: { firstUp: string | null; rungs: Array<{ id: string; label: string; state: string; tier: string; models: number }> } | null
  cloud: Array<{ id: string; keyPresent: boolean; streaming: boolean }>
  hermes?: { reachable: boolean; url: string; models: string[]; tools: "PARTIAL"; error: string | null; note: string }
}


export type { SigilState } from "@/lib/companion-ai/sigil"
