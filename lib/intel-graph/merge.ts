/**
 * Pure graph merge + cross-link ("databases talk and mesh").
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import {
  edgeId,
  nodeId,
  normalizeValue,
  type IntelEdge,
  type IntelGraph,
  type IntelNode,
  type IntelNodeType,
  type IntelSource,
  type KanbanLane,
} from "./model"

export interface NodeInput {
  type: IntelNodeType
  value: string
  label?: string
  source: IntelSource
  props?: Record<string, string>
  lane?: KanbanLane
}
export interface EdgeInput {
  source: string
  target: string
  label: string
  origin: IntelSource
  props?: Record<string, string>
}

export function emptyGraph(now = new Date().toISOString()): IntelGraph {
  return { version: 1, nodes: [], edges: [], updatedAt: now }
}

function cleanProps(p?: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  if (!p) return out
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null || v === "") continue
    out[k.slice(0, 64)] = String(v).slice(0, 2000)
  }
  return out
}

/** Upsert nodes + edges into a graph (returns a new graph). Same canonical key ⇒ merged node. */
export function mergeInto(
  graph: IntelGraph,
  nodes: NodeInput[],
  edges: EdgeInput[] = [],
  now = new Date().toISOString(),
): { graph: IntelGraph; addedNodes: number; mergedNodes: number; addedEdges: number } {
  const byId = new Map(graph.nodes.map((n) => [n.id, { ...n, sources: [...n.sources], props: { ...n.props } }]))
  let addedNodes = 0
  let mergedNodes = 0
  for (const n of nodes) {
    const value = String(n.value ?? "").trim()
    if (!value) continue
    const id = nodeId(n.type, value)
    const existing = byId.get(id)
    if (existing) {
      if (!existing.sources.includes(n.source)) existing.sources.push(n.source)
      existing.props = { ...existing.props, ...cleanProps(n.props) }
      existing.updatedAt = now
      mergedNodes++
    } else {
      byId.set(id, {
        id,
        type: n.type,
        value: normalizeValue(n.type, value),
        label: (n.label || value).slice(0, 200),
        sources: [n.source],
        props: cleanProps(n.props),
        lane: n.lane || "lead",
        createdAt: now,
        updatedAt: now,
      })
      addedNodes++
    }
  }
  const edgeMap = new Map(graph.edges.map((e) => [e.id, e]))
  let addedEdges = 0
  for (const e of edges) {
    if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) continue
    const label = (e.label || "related").slice(0, 80)
    const id = edgeId(e.source, label, e.target)
    const prev = edgeMap.get(id)
    if (prev) {
      // Union per-anchor provenance (which queried selector produced this edge) so shared nodes stay attributable.
      const add = e.props?.anchors
      if (add) {
        const set = new Set([...(prev.props?.anchors || "").split("\n"), ...add.split("\n")].filter(Boolean))
        edgeMap.set(id, { ...prev, props: { ...(prev.props || {}), anchors: [...set].slice(0, 60).join("\n").slice(0, 2000) } })
      }
      continue
    }
    edgeMap.set(id, { id, source: e.source, target: e.target, label, origin: e.origin, props: cleanProps(e.props) })
    addedEdges++
  }
  return {
    graph: { version: 1, nodes: [...byId.values()], edges: [...edgeMap.values()], updatedAt: now },
    addedNodes,
    mergedNodes,
    addedEdges,
  }
}

/**
 * Cross-link pass: derive real structural links between nodes already in the graph.
 *  - email → its domain node (and creates the domain node if absent)
 *  - url → its host domain node
 *  - any node whose props/label mention another node's exact value (≥ 4 chars, for
 *    email/domain/ip/username/phone) gets a "mentions" edge.
 * No inference beyond literal string matches.
 */
export function crossLink(graph: IntelGraph, now = new Date().toISOString()): { graph: IntelGraph; addedEdges: number; addedNodes: number } {
  const nodes: NodeInput[] = []
  const edges: EdgeInput[] = []
  for (const n of graph.nodes) {
    if (n.type === "email") {
      const dom = n.value.split("@")[1]
      if (dom) {
        nodes.push({ type: "domain", value: dom, source: "transform", props: { derived_from: n.id } })
        edges.push({ source: n.id, target: nodeId("domain", dom), label: "at domain", origin: "transform" })
      }
    }
    if (n.type === "url") {
      try {
        const host = new URL(n.value).hostname
        if (host) {
          nodes.push({ type: "domain", value: host, source: "transform", props: { derived_from: n.id } })
          edges.push({ source: n.id, target: nodeId("domain", host), label: "hosted on", origin: "transform" })
        }
      } catch {
        /* not a URL */
      }
    }
  }
  const step1 = mergeInto(graph, nodes, edges, now)
  const g = step1.graph
  const linkable = g.nodes.filter((n) => ["email", "domain", "ip", "username", "phone"].includes(n.type) && n.value.length >= 4)
  const mentionEdges: EdgeInput[] = []
  if (linkable.length && linkable.length * g.nodes.length <= 4_000_000) {
    for (const n of g.nodes) {
      const hay = (n.label + " " + Object.values(n.props).join(" ")).toLowerCase()
      for (const t of linkable) {
        if (t.id === n.id) continue
        if (n.props.derived_from === t.id) continue
        const idx = hay.indexOf(t.value)
        if (idx < 0) continue
        // word-ish boundary to avoid "ab.com" inside "crab.com"
        const before = idx === 0 ? " " : hay[idx - 1]
        if (/[a-z0-9]/.test(before)) continue
        mentionEdges.push({ source: n.id, target: t.id, label: "mentions", origin: "transform" })
      }
    }
  }
  const step2 = mergeInto(g, [], mentionEdges, now)
  return { graph: step2.graph, addedEdges: step1.addedEdges + step2.addedEdges, addedNodes: step1.addedNodes }
}

export function setLane(graph: IntelGraph, id: string, lane: KanbanLane, now = new Date().toISOString()): IntelGraph | null {
  const n = graph.nodes.find((x) => x.id === id)
  if (!n) return null
  return { ...graph, nodes: graph.nodes.map((x) => (x.id === id ? { ...x, lane, updatedAt: now } : x)), updatedAt: now }
}

export function removeNode(graph: IntelGraph, id: string, now = new Date().toISOString()): IntelGraph {
  return {
    version: 1,
    nodes: graph.nodes.filter((n) => n.id !== id),
    edges: graph.edges.filter((e) => e.source !== id && e.target !== id),
    updatedAt: now,
  }
}

export function neighbors(graph: IntelGraph, id: string): { nodes: IntelNode[]; edges: IntelEdge[] } {
  const edges = graph.edges.filter((e) => e.source === id || e.target === id)
  const ids = new Set(edges.flatMap((e) => [e.source, e.target]))
  return { nodes: graph.nodes.filter((n) => ids.has(n.id)), edges }
}
