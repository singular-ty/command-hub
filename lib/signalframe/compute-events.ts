/**
 * WhisperMesh compute events — normalized job/route/node records on the
 * existing SignalFrame system bus. Large artifacts travel by hash/id only.
 * Prompt bodies and API keys are never included.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { appendJsonl, fabricDataDir, readJsonl } from "@/lib/compute-fabric/store"
import { postTeamMessage } from "@/lib/signalframe/team-bus"
import type { ArtifactRecord, FabricJob, FabricNode, RouteDecision } from "@/lib/compute-fabric/types"
import path from "node:path"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type ComputeEventKind = "route" | "job" | "node" | "artifact" | "heartbeat"

export interface ComputeEvent {
  id: string
  kind: ComputeEventKind
  at: number
  routeRequestId?: string
  jobId?: string
  nodeId?: string
  model?: string | null
  outcome?: string
  transport?: string
  privacy?: string
  artifactId?: string
  sha256?: string
  size?: number
  reachability?: string
  summary: string
  hold: typeof HOLD
  lattice_sync: false
}

export function computeEventsPath(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "compute-events.jsonl")
}

export function listComputeEvents(limit = 100, env?: Record<string, string | undefined>): ComputeEvent[] {
  const all = readJsonl<ComputeEvent>(computeEventsPath(env))
  if (limit <= 0) return all
  return all.slice(-limit)
}

export function publishComputeEvent(
  partial: Omit<ComputeEvent, "id" | "hold" | "lattice_sync"> & { id?: string },
  env?: Record<string, string | undefined>,
): ComputeEvent {
  const event: ComputeEvent = {
    ...partial,
    id: partial.id?.trim() || randomUUID(),
    hold: HOLD,
    lattice_sync: false,
  }
  appendJsonl(computeEventsPath(env), event)
  // Metadata only on the existing bus — no artifact bytes, no prompts, no keys.
  try {
    postTeamMessage({
      channel: "system",
      from: "compute-fabric",
      body: JSON.stringify({
        type: "compute-event",
        id: event.id,
        kind: event.kind,
        at: event.at,
        routeRequestId: event.routeRequestId,
        jobId: event.jobId,
        nodeId: event.nodeId,
        model: event.model,
        outcome: event.outcome,
        transport: event.transport,
        privacy: event.privacy,
        artifactId: event.artifactId,
        sha256: event.sha256,
        size: event.size,
        reachability: event.reachability,
        summary: event.summary,
        hold: HOLD,
        lattice_sync: false,
      }),
    })
  } catch {
    // jsonl is the source of truth; a bus write failure is not invented as published-to-bus.
  }
  return event
}

export function eventFromRoute(decision: RouteDecision): Omit<ComputeEvent, "id" | "hold" | "lattice_sync"> {
  return {
    kind: "route",
    at: decision.at,
    routeRequestId: decision.requestId,
    nodeId: decision.chosenTarget?.nodeId,
    model: decision.chosenTarget?.model ?? null,
    outcome: decision.outcome,
    transport: decision.chosenTarget?.runtime ?? undefined,
    privacy: decision.privacy,
    summary: decision.reason,
  }
}

export function eventFromJob(job: FabricJob): Omit<ComputeEvent, "id" | "hold" | "lattice_sync"> {
  return {
    kind: "job",
    at: job.finishedAt ?? job.startedAt ?? job.createdAt,
    jobId: job.id,
    routeRequestId: job.provenance.routeRequestId ?? job.route?.requestId,
    nodeId: job.provenance.sourceNodeId ?? job.route?.chosenTarget?.nodeId ?? undefined,
    model: job.provenance.model ?? job.route?.chosenTarget?.model ?? null,
    outcome: job.status,
    transport: job.route?.chosenTarget?.runtime,
    privacy: job.privacy,
    artifactId: job.artifactId ?? job.inputs[0]?.artifactId,
    sha256: job.inputs[0]?.sha256,
    summary: job.error || job.route?.reason || `${job.status} ${job.type}`,
  }
}

export function eventFromNode(node: FabricNode, at = Date.now()): Omit<ComputeEvent, "id" | "hold" | "lattice_sync"> {
  return {
    kind: "node",
    at,
    nodeId: node.id,
    reachability: node.reachability,
    outcome: node.reachability,
    summary: `${node.id} ${node.reachability}: ${node.reachabilityNote}`,
  }
}

export function eventFromArtifact(rec: ArtifactRecord): Omit<ComputeEvent, "id" | "hold" | "lattice_sync"> {
  return {
    kind: "artifact",
    at: rec.createdAt,
    nodeId: rec.sourceNodeId,
    model: rec.model,
    artifactId: rec.id,
    sha256: rec.sha256,
    size: rec.size,
    summary: `artifact ${rec.id} sha256=${rec.sha256} size=${rec.size}`,
  }
}

export function publishRouteEvent(decision: RouteDecision, env?: Record<string, string | undefined>): ComputeEvent {
  return publishComputeEvent(eventFromRoute(decision), env)
}

export function publishJobEvent(job: FabricJob, env?: Record<string, string | undefined>): ComputeEvent {
  return publishComputeEvent(eventFromJob(job), env)
}

export function publishNodeEvent(node: FabricNode, env?: Record<string, string | undefined>, at?: number): ComputeEvent {
  return publishComputeEvent(eventFromNode(node, at), env)
}

export function publishArtifactEvent(rec: ArtifactRecord, env?: Record<string, string | undefined>): ComputeEvent {
  return publishComputeEvent(eventFromArtifact(rec), env)
}
