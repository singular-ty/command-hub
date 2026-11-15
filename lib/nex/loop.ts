/**
 * NEX agent loop: assemble context, pick a GhostRelay route class, optionally
 * run registered tools, complete through the chosen model, log to WhisperMesh
 * and the NEX transcript (provenance included).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { ghostRelayRoute } from "@/lib/ghostrelay"
import { publishComputeEvent } from "@/lib/signalframe/compute-events"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import type { PrivacyPolicy } from "@/lib/compute-fabric/types"
import { assembleNexContext, type ContextHooks } from "./context"
import { createOllamaModelClient } from "./model-client"
import { pickNexRouteClass } from "./route-class"
import { appendNexTurn } from "./store"
import { runNexTool } from "./tools"
import { HOLD, type NexModelClient, type NexRequest, type NexToolResult, type NexTurn } from "./types"

export interface NexLoopHooks extends ContextHooks {
  probe?: ProbeHooks
  modelClient?: NexModelClient
  env?: Record<string, string | undefined>
  skipStore?: boolean
}

export async function runNexTurn(req: NexRequest, hooks: NexLoopHooks = {}): Promise<NexTurn> {
  const id = req.requestId?.trim() || randomUUID()
  const at = hooks.now ? hooks.now() : Date.now()
  const privacy: PrivacyPolicy = req.privacy === "remote-ok" ? "remote-ok" : "local-only"
  const routeClass = pickNexRouteClass({ ...req, privacy })
  const env = hooks.env

  publishComputeEvent(
    { kind: "job", at, jobId: id, outcome: "dispatching", summary: `nex turn start class=${routeClass}`, privacy },
    env,
  )

  const context = await assembleNexContext(req.text, hooks)
  publishComputeEvent(
    {
      kind: "job",
      at: hooks.now ? hooks.now() : Date.now(),
      jobId: id,
      outcome: "dispatching",
      summary: `nex context: ${context.sources.map((s) => `${s.id}=${s.available ? "available" : "unavailable"}`).join(", ")}`,
    },
    env,
  )

  const toolResults: NexToolResult[] = []
  for (const name of req.tools ?? []) {
    toolResults.push(await runNexTool(name, { query: req.text }, { commanderToken: req.commanderToken }))
  }

  const { decision } = await ghostRelayRoute(
    {
      privacy,
      routeClass,
      contextTags: req.contextTags,
      capability: routeClass === "vision" ? "vision" : "text",
      modelPreference: req.modelPreference,
      requestId: id,
    },
    hooks.probe,
  )

  const target = decision.chosenTarget
  let reply: string | null = null
  let error: string | null = null

  if (decision.outcome !== "routed_local" && decision.outcome !== "routed_remote") {
    error = `${decision.outcome}: ${decision.reason}`
  } else if (!target?.model || !target.baseUrl) {
    error = "route has no model or baseUrl; NEX will not invent a completion"
  } else if (decision.outcome === "routed_remote") {
    error =
      "remote route selected but NEX will not send this turn remotely unless a future complete path is used; no silent remote completion"
  } else {
    const client = hooks.modelClient ?? createOllamaModelClient()
    const systemParts = [
      "You are NEX, the operator-facing agent identity of EchoNexus. You are not a specific model.",
      "Use only the measured context below. If a source is unavailable, say so. Do not invent memory or tool results.",
      context.promptBlock,
    ]
    if (toolResults.length) {
      systemParts.push(
        "Tool results:\n" +
          toolResults.map((t) => `- ${t.name}: ${t.status} — ${t.detail}`).join("\n"),
      )
    }
    const result = await client.complete({
      model: target.model,
      baseUrl: target.baseUrl,
      images: req.images,
      messages: [
        { role: "system", content: systemParts.join("\n\n") },
        { role: "user", content: req.text, images: req.images },
      ],
    })
    if (result.ok && result.text) reply = result.text
    else error = result.error || "model returned no text"
  }

  const turn: NexTurn = {
    id,
    at,
    request: {
      text: req.text,
      privacy,
      routeClass,
      contextTags: req.contextTags,
      modelPreference: req.modelPreference,
      tools: req.tools,
      requestId: id,
      imageCount: req.images?.length ?? 0,
      commanderTokenPresent: Boolean(req.commanderToken),
    },
    context,
    routeClass,
    route: decision,
    tools: toolResults,
    model: {
      name: target?.model ?? null,
      runtime: target?.runtime ?? null,
      nodeId: target?.nodeId ?? null,
    },
    reply,
    error,
    provenance: {
      routeRequestId: decision.requestId,
      model: target?.model ?? null,
      nodeId: target?.nodeId ?? null,
      transport: target?.runtime ?? null,
      contextSources: context.sources.filter((s) => s.available).map((s) => s.id),
      toolNames: toolResults.map((t) => t.name),
    },
    hold: HOLD,
    lattice_sync: false,
  }

  if (!hooks.skipStore) appendNexTurn(turn, env)
  publishComputeEvent(
    {
      kind: "job",
      at: hooks.now ? hooks.now() : Date.now(),
      jobId: id,
      outcome: error ? "failed" : "complete",
      nodeId: turn.model.nodeId ?? undefined,
      model: turn.model.name,
      transport: turn.model.runtime ?? undefined,
      privacy,
      summary: error ? `nex turn failed: ${error}` : `nex turn complete via ${turn.model.name}`,
    },
    env,
  )
  return turn
}
