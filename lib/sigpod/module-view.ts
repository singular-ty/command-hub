/**
 * Measured view helpers for the legacy CommandHub SigPodModule.
 * Live status comes from GET /api/sigpod. The synthetic mesh stub is unused here.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { FabricNode, FabricSnapshot, ModelRecord } from "@/lib/compute-fabric/types"
import { describeNodeHardware } from "@/lib/signalframe/compute-job-frame"

export interface SigPodNodeView {
  id: string
  name: string
  role: string
  reachability: string
  reachabilityNote: string
  gpuType: string
  memoryLabel: string
  models: string[]
  lastHeartbeat: number | null
}

export type SigPodConnectionLabel = "PROBED" | "NO LIVE NODE" | "API ERROR" | "NO SNAPSHOT"

export function modelsOnNode(nodeId: string, models: ModelRecord[]): string[] {
  return models.filter((m) => m.nodeId === nodeId && m.presence === "present").map((m) => m.name)
}

export function fabricNodeToView(node: FabricNode, models: ModelRecord[] = []): SigPodNodeView {
  const hw = describeNodeHardware(node)
  return {
    id: node.id,
    name: node.label || node.id,
    role: node.role,
    reachability: node.reachability,
    reachabilityNote: node.reachabilityNote,
    gpuType: hw.gpu,
    memoryLabel: hw.memory,
    models: modelsOnNode(node.id, models),
    lastHeartbeat: node.lastHeartbeatAt ?? node.probedAt ?? null,
  }
}

export function connectionFromSnapshot(snap: FabricSnapshot | null, error?: string | null): {
  isProbed: boolean
  label: SigPodConnectionLabel
} {
  if (error) return { isProbed: false, label: "API ERROR" }
  if (!snap) return { isProbed: false, label: "NO SNAPSHOT" }
  const probed = snap.nodes.some((n) => n.reachability === "probed")
  return { isProbed: probed, label: probed ? "PROBED" : "NO LIVE NODE" }
}
