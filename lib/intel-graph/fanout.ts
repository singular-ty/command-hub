/**
 * Connector-mesh fan-out: one selector → every applicable transform (free, local, and keyed ones that are
 * configured) in parallel → merged + cross-linked into the intel graph. Optional second hop runs only
 * free on-box transforms (Exploit-DB offline, Tumbleweed, DB-search) on the new nodes, so e.g.
 * IP → Shodan CVEs → public exploits chains without spending credits.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { nodeId, type IntelGraph, type IntelNodeType } from "./model"
import { crossLink } from "./merge"
import { mergeTransformOutput, runTransform } from "./service"
import { costOf, missingKeys, transformsFor, type TransformCtx, type TransformDef } from "./transforms"

export interface FanoutResult {
  transform: string
  name: string
  provider: string
  cost: string
  hop: 1 | 2
  input: string
  status: "ok" | "needs_key" | "error"
  entities: number
  error?: string
  detail?: string
  messages?: string[]
}

export interface FanoutOptions {
  /** Restrict to these transform ids (default: all applicable). */
  transforms?: string[]
  /** Run configured keyed transforms (may spend the operator's credits). Default true. */
  includeKeyed?: boolean
  /** Run passive-network free transforms (DNS, crt.sh, InternetDB, HIBP catalog…). Default true. */
  includeNetwork?: boolean
  /** 1 = direct pivots; 2 = + free on-box transforms on new nodes. Default 2. */
  depth?: 1 | 2
  /** Max new nodes to expand on hop 2. */
  hop2Cap?: number
  ctx?: TransformCtx
  operator?: string
}

function eligible(t: TransformDef, o: FanoutOptions, hop: 1 | 2): boolean {
  if (o.transforms?.length && !o.transforms.includes(t.id)) return false
  const cost = costOf(t)
  if (hop === 2) return cost !== "keyed" && t.kind !== "passive-network" && t.kind !== "local"
  if (cost === "keyed" && o.includeKeyed === false) return false
  if (t.kind === "passive-network" && o.includeNetwork === false) return false
  return true
}

async function runOn(
  graph: IntelGraph,
  node: { id: string; type: IntelNodeType; value: string },
  defs: TransformDef[],
  hop: 1 | 2,
  o: FanoutOptions,
): Promise<{ graph: IntelGraph; results: FanoutResult[]; newIds: string[] }> {
  const results: FanoutResult[] = []
  const newIds: string[] = []
  const outs = await Promise.all(
    defs.map(async (t) => {
      if (missingKeys(t).length) return { t, out: { ok: false as const, error: "needs_key", detail: `Set ${missingKeys(t).join(" + ")}` } }
      return { t, out: await runTransform(t.id, { type: node.type, value: node.value }, o.ctx ?? {}, o.operator) }
    }),
  )
  let g = graph
  for (const { t, out } of outs) {
    const base = { transform: t.id, name: t.name, provider: t.provider || "Singular/ty", cost: costOf(t), hop, input: node.id }
    if (!out.ok) {
      results.push({ ...base, status: out.error === "needs_key" ? "needs_key" : "error", entities: 0, error: out.error, detail: out.detail })
      continue
    }
    const before = new Set(g.nodes.map((n) => n.id))
    g = mergeTransformOutput(g, node, t.id, out).graph
    for (const n of g.nodes) if (!before.has(n.id)) newIds.push(n.id)
    results.push({ ...base, status: "ok", entities: out.entities.length, messages: out.messages })
  }
  return { graph: g, results, newIds }
}

export async function fanOut(
  graph: IntelGraph,
  nodeKey: string,
  o: FanoutOptions = {},
): Promise<{ ok: true; graph: IntelGraph; added: number; edges: number; results: FanoutResult[] } | { ok: false; error: string; status: number }> {
  const node = graph.nodes.find((n) => n.id === nodeKey)
  if (!node) return { ok: false, error: "node_not_found", status: 404 }
  const n0 = graph.nodes.length
  const e0 = graph.edges.length
  const hop1 = transformsFor(node.type).filter((t) => eligible(t, o, 1))
  let { graph: g, results, newIds } = await runOn(graph, node, hop1, 1, o)
  if ((o.depth ?? 2) >= 2) {
    const cap = Math.min(Math.max(o.hop2Cap ?? 40, 0), 200)
    for (const id of newIds.slice(0, cap)) {
      const n = g.nodes.find((x) => x.id === id)
      if (!n) continue
      const defs = transformsFor(n.type).filter((t) => eligible(t, o, 2))
      if (!defs.length) continue
      const r = await runOn(g, n, defs, 2, o)
      g = r.graph
      results.push(...r.results)
    }
  }
  const linked = crossLink(g)
  return { ok: true, graph: linked.graph, added: linked.graph.nodes.length - n0, edges: linked.graph.edges.length - e0, results }
}

export { nodeId }
