/**
 * View-model for the SignalFrame compute/job Frame.
 * Maps a measured fabric snapshot (and optional latest job) into fields
 * the Frame can show: route, model, node, transport, provenance.
 * Empty fields stay empty — this never invents a live job or "mesh active".
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { FabricJob, FabricNode, FabricSnapshot, RouteDecision } from "@/lib/compute-fabric/types"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export interface ComputeJobFrameView {
  source: "/api/sigpod"
  generatedAt: number | null
  hasSnapshot: boolean
  route: {
    requestId: string | null
    outcome: string | null
    reason: string | null
    privacy: string | null
    allowedRemote: boolean | null
  }
  model: string | null
  node: { id: string | null; label: string | null; reachability: string | null }
  transport: string | null
  provenance: {
    sourceNodeId: string | null
    model: string | null
    routeRequestId: string | null
    decidedAt: number | null
    artifactId: string | null
    sha256: string | null
  }
  job: { id: string | null; status: string | null; type: string | null }
  runpod: { status: string; configured: boolean } | null
  note: string
  hold: typeof HOLD
  lattice_sync: false
}

const EMPTY_ROUTE = {
  requestId: null,
  outcome: null,
  reason: null,
  privacy: null,
  allowedRemote: null,
}

const EMPTY_NODE = { id: null, label: null, reachability: null }

const EMPTY_PROVENANCE = {
  sourceNodeId: null,
  model: null,
  routeRequestId: null,
  decidedAt: null,
  artifactId: null,
  sha256: null,
}

export function computeJobFrameView(
  snap: FabricSnapshot | null | undefined,
  opts?: { jobId?: string; routeRequestId?: string },
): ComputeJobFrameView {
  if (!snap) {
    return {
      source: "/api/sigpod",
      generatedAt: null,
      hasSnapshot: false,
      route: { ...EMPTY_ROUTE },
      model: null,
      node: { ...EMPTY_NODE },
      transport: null,
      provenance: { ...EMPTY_PROVENANCE },
      job: { id: null, status: null, type: null },
      runpod: null,
      note: "No measured snapshot yet. This frame does not invent a live job or mesh.",
      hold: HOLD,
      lattice_sync: false,
    }
  }

  const job = pickJob(snap.jobs, opts?.jobId, opts?.routeRequestId)
  const route = job?.route ?? pickRoute(snap.routes, opts?.routeRequestId)
  const target = route?.chosenTarget ?? null
  const node = target?.nodeId ? snap.nodes.find((n) => n.id === target.nodeId) ?? null : null
  const artifactId = job?.artifactId ?? job?.inputs[0]?.artifactId ?? null
  const sha256 =
    (artifactId && snap.artifacts.find((a) => a.id === artifactId)?.sha256) || job?.inputs[0]?.sha256 || null

  const hasAnything = Boolean(job || route)
  return {
    source: "/api/sigpod",
    generatedAt: snap.generatedAt,
    hasSnapshot: true,
    route: {
      requestId: route?.requestId ?? null,
      outcome: route?.outcome ?? null,
      reason: route?.reason ?? null,
      privacy: route?.privacy ?? job?.privacy ?? null,
      allowedRemote: route?.allowedRemote ?? null,
    },
    model: target?.model ?? job?.provenance.model ?? null,
    node: {
      id: target?.nodeId ?? node?.id ?? job?.provenance.sourceNodeId ?? null,
      label: node?.label ?? null,
      reachability: node?.reachability ?? null,
    },
    transport: target?.runtime ?? null,
    provenance: {
      sourceNodeId: job?.provenance.sourceNodeId ?? target?.nodeId ?? null,
      model: job?.provenance.model ?? target?.model ?? null,
      routeRequestId: job?.provenance.routeRequestId ?? route?.requestId ?? null,
      decidedAt: job?.provenance.decidedAt ?? route?.at ?? null,
      artifactId,
      sha256,
    },
    job: {
      id: job?.id ?? null,
      status: job?.status ?? null,
      type: job?.type ?? null,
    },
    runpod: snap.runpod ? { status: snap.runpod.status, configured: snap.runpod.configured } : null,
    note: hasAnything
      ? "Measured from the compute fabric. Artifacts are referenced by id and sha256 only."
      : "Snapshot loaded, but no route or job is recorded yet. Nothing here is invented as running.",
    hold: HOLD,
    lattice_sync: false,
  }
}

function pickJob(jobs: FabricJob[], jobId?: string, routeRequestId?: string): FabricJob | null {
  if (!jobs.length) return null
  if (jobId) return jobs.find((j) => j.id === jobId) ?? null
  if (routeRequestId) {
    return (
      jobs.find((j) => j.provenance.routeRequestId === routeRequestId || j.route?.requestId === routeRequestId) ?? null
    )
  }
  return [...jobs].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] ?? null
}

function pickRoute(routes: RouteDecision[], routeRequestId?: string): RouteDecision | null {
  if (!routes.length) return null
  if (routeRequestId) return routes.find((r) => r.requestId === routeRequestId) ?? null
  return [...routes].sort((a, b) => b.at - a.at)[0] ?? null
}

export function describeNodeHardware(node: FabricNode | null | undefined): { gpu: string; memory: string } {
  if (!node) return { gpu: "—", memory: "—" }
  const gpuDevices = node.capability?.gpu
  if (gpuDevices?.present && gpuDevices.devices[0]?.name) {
    const d = gpuDevices.devices[0]
    const mem = d.memoryTotalMiB != null ? ` ${d.memoryTotalMiB} MiB` : ""
    return { gpu: `${d.name}${mem} (nvidia-smi)`, memory: memoryLabel(node) }
  }
  if (gpuDevices && (gpuDevices.source === "unavailable" || !gpuDevices.present)) {
    const detail = gpuDevices.error ? ` (${gpuDevices.error})` : ""
    return { gpu: `no GPU observed${detail}`, memory: memoryLabel(node) }
  }
  if (node.declaredHardware.gpu) {
    return { gpu: `${node.declaredHardware.gpu} (declared, not probed)`, memory: memoryLabel(node) }
  }
  return { gpu: "none observed", memory: memoryLabel(node) }
}

function memoryLabel(node: FabricNode): string {
  const bytes = node.capability?.ram.memTotalBytes
  if (bytes != null) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB (procfs)`
  return "—"
}
