/**
 * ECHONEXUS COMPANION CORE — shared types.
 *
 * The companion's own agent runtime (not Hermes, not a cloud framework). Models are swappable behind
 * ModelAdapter; capabilities come from the tool registry + infrastructure policy, never from a prompt.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

/** JSON-schema subset the registry validates (object/string/number/integer/boolean/array, required, enum). */
export interface JsonSchema {
  type: "object" | "string" | "number" | "integer" | "boolean" | "array"
  description?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  enum?: Array<string | number>
  maxLength?: number
  minimum?: number
  maximum?: number
  additionalProperties?: boolean
}

/**
 * Risk class drives authorization in infrastructure (policy/engine.ts), not in the model prompt.
 *  read         — observe only
 *  write        — edits inside a designated dev workspace
 *  exec         — runs a command inside a designated dev workspace
 *  destructive  — deletes/overwrites history (rm -r, reset --hard, force push…) — human approval
 *  privileged   — OS/admin, production deploy, paid compute, credentials, network exposure — human approval
 */
/** "memory" = append to the companion's own learned-memory store (provenance-stamped, operator-reviewable). */
export type RiskClass = "read" | "memory" | "write" | "exec" | "destructive" | "privileged"

export interface ToolContext {
  conversationId: string
  taskId: string
  signal: AbortSignal
  /** designated workspace root this turn may touch (realpath) */
  workspace: string | null
  actor: string
}

export interface ToolResult {
  ok: boolean
  /** structured data returned to the model (already redacted) */
  data?: unknown
  error?: string
}

export interface ToolDef {
  name: string
  description: string
  risk: RiskClass
  parameters: JsonSchema
  /** optional per-call risk escalation (e.g. a command that matches a destructive pattern) */
  classify?: (args: Record<string, unknown>) => RiskClass
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>
}

export type ChatRole = "system" | "user" | "assistant" | "tool"

export interface ToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface ChatMessage {
  role: ChatRole
  content: string
  toolCalls?: ToolCall[]
  /** for role=tool */
  toolCallId?: string
  toolName?: string
}

export type TaskStatus = "queued" | "running" | "awaiting_approval" | "completed" | "failed" | "cancelled" | "interrupted"

export interface TaskStep {
  n: number
  kind: "plan" | "model" | "tool" | "authorization" | "verify" | "error"
  at: string
  detail: Record<string, unknown>
}

export interface TaskState {
  id: string
  conversationId: string
  objective: string
  status: TaskStatus
  model: string
  createdAt: string
  updatedAt: string
  steps: TaskStep[]
  result: string | null
  error: string | null
}

export type AgentEvent =
  | { type: "task"; taskId: string; status: TaskStatus }
  | { type: "plan"; tools: string[]; maxSteps: number }
  | { type: "budget"; step: number; receipt: Record<string, unknown> }
  | { type: "token"; text: string }
  | { type: "tool_call"; call: ToolCall; risk: RiskClass }
  | { type: "authorization"; tool: string; decision: "allow" | "deny" | "needs_approval"; reason: string }
  | { type: "tool_result"; tool: string; ok: boolean; preview: string }
  | { type: "verify"; ok: boolean; detail: string }
  | { type: "done"; reply: string; status: TaskStatus }
  | { type: "error"; error: string }
