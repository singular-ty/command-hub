/**
 * NEX — model-agnostic agent identity layer.
 * NEX is not a model. It assembles context, picks a GhostRelay route class,
 * may call registered tools, and records provenance.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { RouteClass } from "@/lib/ghostrelay"
import type { PrivacyPolicy, RouteDecision } from "@/lib/compute-fabric/types"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export interface NexMessage {
  role: "system" | "user" | "assistant" | "tool"
  content: string
  images?: string[]
  toolName?: string
}

export interface NexRequest {
  text: string
  images?: string[]
  privacy?: PrivacyPolicy
  routeClass?: RouteClass
  contextTags?: string[]
  modelPreference?: string
  tools?: string[]
  /** Verified Commander token for destructive tools. A client boolean is not approval. */
  commanderToken?: string
  requestId?: string
}

export interface NexContextSource {
  id: "brain-hemisphere" | "ghostlight-vault"
  available: boolean
  note: string
  excerpts: Array<{ id?: string; text: string; score?: number }>
}

export interface NexContext {
  assembledAt: number
  sources: NexContextSource[]
  promptBlock: string
}

export interface NexToolResult {
  name: string
  ok: boolean
  status: "ok" | "denied" | "unavailable" | "error"
  destructive: boolean
  commanderApproved: boolean
  governorConsulted: boolean
  detail: string
  payload?: unknown
}

export interface NexModelRequest {
  model: string
  baseUrl: string
  messages: NexMessage[]
  images?: string[]
}

export interface NexModelResult {
  ok: boolean
  text: string | null
  model: string
  error: string | null
  latencyMs: number
}

export interface NexModelClient {
  complete(req: NexModelRequest): Promise<NexModelResult>
}

export interface NexTurn {
  id: string
  at: number
  request: Omit<NexRequest, "images" | "commanderToken"> & { imageCount: number; commanderTokenPresent: boolean }
  context: NexContext
  routeClass: RouteClass
  route: RouteDecision | null
  tools: NexToolResult[]
  model: { name: string | null; runtime: string | null; nodeId: string | null }
  reply: string | null
  error: string | null
  provenance: {
    routeRequestId: string | null
    model: string | null
    nodeId: string | null
    transport: string | null
    contextSources: string[]
    toolNames: string[]
  }
  hold: typeof HOLD
  lattice_sync: false
}
