/**
 * Server-side operations: run a transform on a graph node, merge results, audit.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendAudit } from "@/lib/offsec/scope-ladder"
import { nodeId, type IntelGraph, type IntelNodeType } from "./model"
import { crossLink, mergeInto } from "./merge"
import { getTransform, type TransformCtx, type TransformOutput } from "./transforms"

export async function runTransform(
  transformId: string,
  input: { type: IntelNodeType; value: string },
  ctx: TransformCtx = {},
  operator?: string,
): Promise<TransformOutput & { transform?: string }> {
  const t = getTransform(transformId)
  if (!t) return { ok: false, error: "unknown_transform" }
  if (!t.inputTypes.includes(input.type)) return { ok: false, error: "input_type_not_supported", detail: `${t.id} accepts ${t.inputTypes.join(", ")}` }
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
  if (!out.ok) return { ok: false, error: out.error, detail: out.detail, status: out.error === "unknown_transform" ? 404 : 400 }
  const merged = mergeInto(
    graph,
    out.entities.map((e) => ({ type: e.type, value: e.value, label: e.label, source: "transform" as const, props: { ...(e.props || {}), via: transformId } })),
    out.entities.map((e) => ({ source: node.id, target: nodeId(e.type, e.value), label: e.link, origin: "transform" as const, props: { via: transformId } })),
  )
  const linked = crossLink(merged.graph)
  return { ok: true, graph: linked.graph, added: merged.addedNodes + linked.addedNodes, edges: merged.addedEdges + linked.addedEdges, messages: out.messages }
}
