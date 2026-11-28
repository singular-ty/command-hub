/**
 * Client-safe bridge from an investigator case into the native Intel Graph model, so the board's
 * outermost zoom level reuses the existing deck.gl 3D data-web (components/intel-graph/graph-3d)
 * and "push to Intel Graph" merges the case into /intelligence/graph instead of duplicating it.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { emptyGraph, mergeInto, type EdgeInput, type NodeInput } from "@/lib/intel-graph/merge"
import { nodeId, type IntelGraph, type IntelNodeType } from "@/lib/intel-graph/model"
import type { InvestigatorCase } from "./model"

const KIND_TO_INTEL: Record<string, IntelNodeType> = {
  organization: "organization",
  person: "person",
  domain: "domain",
  ip: "ip",
  nameserver: "domain",
  mailserver: "domain",
  repository: "url",
  account: "username",
  filing: "document",
  document: "document",
  event: "event",
  identifier: "record",
  location: "location",
  product: "technology",
  note: "note",
}

/** Map a case onto Intel Graph node/edge inputs (used by the 3D zoom level and "push to Intel Graph"). */
export function caseToIntelInputs(c: InvestigatorCase): { nodes: NodeInput[]; edges: EdgeInput[]; idMap: Map<string, string> } {
  const idMap = new Map<string, string>()
  const nodes: NodeInput[] = c.entities.map((e) => {
    const type = KIND_TO_INTEL[e.kind] || "note"
    const value = e.kind === "repository" && e.sources[0] ? e.sources[0].url : e.value || e.label
    const nid = nodeId(type, String(value))
    idMap.set(e.id, nid)
    return {
      type,
      value,
      label: e.label,
      source: "manual" as const,
      props: { origin: `investigator:${c.id}`, evidence: e.state, confidence: String(e.confidence), column: e.column, ...(e.sources[0] ? { source_url: e.sources[0].url } : {}) },
      lane: e.column === "verified" ? "confirmed" : e.column === "leads" ? "lead" : "investigating",
    }
  })
  const edges: EdgeInput[] = []
  for (const k of c.connections) {
    const s = idMap.get(k.from)
    const t = idMap.get(k.to)
    if (s && t) edges.push({ source: s, target: t, label: k.label, origin: "manual", props: { evidence: k.state, confidence: String(k.confidence) } })
  }
  return { nodes, edges, idMap }
}

/** Self-contained IntelGraph for the case (for the 3D zoom level); also returns entity→node ids. */
export function caseToIntelGraph(c: InvestigatorCase): { graph: IntelGraph; idMap: Map<string, string> } {
  const { nodes, edges, idMap } = caseToIntelInputs(c)
  return { graph: mergeInto(emptyGraph(c.updatedAt), nodes, edges, c.updatedAt).graph, idMap }
}
