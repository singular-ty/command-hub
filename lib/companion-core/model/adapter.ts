/**
 * Companion Core — model adapter interface. Any backend (Ollama today; llama.cpp, vLLM, a remote SigPod worker or an
 * optional cloud provider later) implements this. The agent loop never talks to a vendor API directly.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ChatMessage, JsonSchema, ToolCall } from "../types"

export interface ModelToolSpec {
  name: string
  description: string
  parameters: JsonSchema
}

export interface ModelRequest {
  model: string
  messages: ChatMessage[]
  tools?: ModelToolSpec[]
  temperature?: number
  numCtx?: number
  signal?: AbortSignal
  onToken?: (t: string) => void
}

export interface ModelResponse {
  ok: boolean
  content: string
  toolCalls: ToolCall[]
  /** "native" = backend tool-calling API; "text" = parsed from a fenced block; "none" */
  toolMode: "native" | "text" | "none"
  model: string
  error?: string
  evalCount?: number
  /** prompt tokens the backend actually evaluated (Ollama prompt_eval_count) — measured, not estimated */
  promptEvalCount?: number
  /** backend timings (ms) when reported: model load vs prompt eval vs generation */
  timings?: { loadMs: number | null; promptEvalMs: number | null; evalMs: number | null; totalMs: number | null }
  durationMs: number
}

export interface ModelAdapter {
  readonly id: string
  chat(req: ModelRequest): Promise<ModelResponse>
  listModels(signal?: AbortSignal): Promise<{ ok: boolean; models: Array<{ name: string; capabilities?: string[] }>; error?: string }>
}
