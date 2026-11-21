/**
 * Server-side operations: run a transform on a graph node, merge results, audit.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendAudit } from "@/lib/offsec/scope-ladder"
import { nodeId, type IntelGraph, type IntelNodeType } from "./model"
import { crossLink, mergeInto, type EdgeInput, type NodeInput } from "./merge"
import { getTransform, missingKeys, type TransformCtx, type TransformOutput } from "./transforms"

export async function runTransform(
  transformId: string,
  input: { type: IntelNodeType; value: string },
  ctx: TransformCtx = {},
  operator?: string,
): Promise<TransformOutput & { transform?: string }> {
  const t = getTransform(transformId)
  if (!t) return { ok: false, error: "unknown_transform" }
  if (!t.inputTypes.includes(input.type)) return { ok: false, error: "input_type_not_supported", detail: `${t.id} accepts ${t.inputTypes.join(", ")}` }
  const missing = missingKeys(t)
  if (missing.length) {
    // Honest not-configured state: never call the upstream, never fabricate output.
    return { ok: false, error: "needs_key", detail: `Set ${missing.join(" + ")} in the hub environment to enable ${t.name}.`, transform: t.id }
  }
  let out: TransformOutput
  try {
    out = await t.run(input, ctx)
  } catch (e) {
    out = { ok: false, error: "transform_failed", detail: (e as Error).message.slice(0, 300) }
  }
  appendAudit({
    scopeId: null,
    capability: `intel-graph:transform:${t.id}`,
    target: input.value.slice(0, 200),
    operator,
    attestation: "hub-token",
    allowed: true,
    reason: out.ok ? `ok:${out.entities.length}` : `error:${out.error}`,
  })
  return { ...out, transform: t.id }
}

export async function applyTransformToGraph(
  graph: IntelGraph,
  nodeKey: string,
  transformId: string,
  ctx: TransformCtx = {},
  operator?: string,
): Promise<{ ok: true; graph: IntelGraph; added: number; edges: number; messages: string[] } | { ok: false; error: string; detail?: string; status: number }> {
  const node = graph.nodes.find((n) => n.id === nodeKey)
  if (!node) return { ok: false, error: "node_not_found", status: 404 }
  const out = await runTransform(transformId, { type: node.type, value: node.value }, ctx, operator)
  if (!out.ok) return { ok: false, error: out.error, detail: out.detail, status: out.error === "unknown_transform" ? 404 : out.error === "needs_key" ? 503 : 400 }
  const merged = mergeTransformOutput(graph, node, transformId, out)
  const linked = crossLink(merged.graph)
  return { ok: true, graph: linked.graph, added: merged.addedNodes + linked.addedNodes, edges: merged.addedEdges + linked.addedEdges, messages: out.messages }
}

/** Merge one transform's output (entities, related chains, input props) under the input node. */
export function mergeTransformOutput(
  graph: IntelGraph,
  node: { id: string; type: IntelNodeType; value: string },
  transformId: string,
  out: Extract<TransformOutput, { ok: true }>,
): ReturnType<typeof mergeInto> {
  const nodes: NodeInput[] = []
  const edges: EdgeInput[] = []
  if (out.inputProps && Object.keys(out.inputProps).length) {
    nodes.push({ type: node.type, value: node.value, source: "transform", props: out.inputProps })
  }
  for (const e of out.entities) {
    nodes.push({ type: e.type, value: e.value, label: e.label, source: "transform", props: { ...(e.props || {}), via: transformId } })
    const eid = nodeId(e.type, e.value)
    edges.push({ source: node.id, target: eid, label: e.link, origin: "transform", props: { ...(e.linkProps || {}), via: transformId } })
    for (const r of e.related || []) {
      nodes.push({ type: r.type, value: r.value, label: r.label, source: "transform", props: { ...(r.props || {}), via: transformId } })
      // anchors = the queried node that produced this chained edge (breach co-occurrence stays attributable per selector).
      edges.push({ source: eid, target: nodeId(r.type, r.value), label: r.link, origin: "transform", props: { via: transformId, anchors: node.id } })
    }
  }
  return mergeInto(graph, nodes, edges)
}
