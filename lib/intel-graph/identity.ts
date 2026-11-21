/**
 * Breach → identity correlation over data ALREADY in the graph (no network). Selectors (email, username, phone,
 * person name) that co-occur with a queried selector inside breach records are grouped into identity candidates.
 * Evidence: "corroborated" = the pair co-occurs in ≥ 2 distinct breaches; "single-breach" = one breach only.
 * Co-occurrence is attributed per queried selector (edge `anchors`), so a breach shared by several queries
 * never links unrelated people; legacy unattributed edges are used only when the breach has a single anchor.
 * Candidates are leads, not identifications.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash } from "crypto"
import type { IntelGraph, IntelNodeType } from "./model"
import { nodeId } from "./model"
import { mergeInto, type EdgeInput, type NodeInput } from "./merge"

const IDENT: ReadonlySet<IntelNodeType> = new Set(["email", "username", "phone", "person"])

export interface IdentityLink {
  a: string
  b: string
  breaches: string[]
  strength: "corroborated" | "single-breach"
}
export interface IdentityCluster {
  id: string
  label: string
  confidence: "corroborated" | "single-breach"
  members: Array<{ id: string; type: IntelNodeType; value: string; label: string }>
  links: IdentityLink[]
  breaches: string[]
}
export interface IdentityResult {
  clusters: IdentityCluster[]
  stats: { breachNodes: number; anchoredPairs: number; ambiguousEdges: number }
}

export function correlateIdentities(graph: IntelGraph, opts: { minBreaches?: number } = {}): IdentityResult {
  const min = Math.max(1, opts.minBreaches ?? 1)
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const anchors = new Map<string, Set<string>>()
  for (const e of graph.edges) {
    const s = byId.get(e.source)
    const t = byId.get(e.target)
    if (s && t && t.type === "breach" && IDENT.has(s.type) && /^exposed in/i.test(e.label)) anchors.set(t.id, (anchors.get(t.id) || new Set()).add(s.id))
  }
  const pairs = new Map<string, Set<string>>()
  let ambiguous = 0
  for (const e of graph.edges) {
    const b = byId.get(e.source)
    const t = byId.get(e.target)
    if (!b || !t || b.type !== "breach" || !IDENT.has(t.type) || !/^co-occurs in/i.test(e.label)) continue
    const known = anchors.get(b.id) || new Set<string>()
    let as = (e.props?.anchors || "").split("\n").filter((x) => x && byId.has(x) && IDENT.has(byId.get(x)!.type))
    if (!as.length) {
      if (known.size === 1) as = [...known]
      else {
        ambiguous++
        continue
      }
    }
    for (const a of as) {
      if (a === t.id) continue
      const k = [a, t.id].sort().join("\u0000")
      pairs.set(k, (pairs.get(k) || new Set()).add(b.id))
    }
  }
  // union-find over qualifying pairs
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  const links: IdentityLink[] = []
  for (const [k, bs] of pairs) {
    if (bs.size < min) continue
    const [a, b] = k.split("\u0000")
    for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x)
    parent.set(find(a), find(b))
    links.push({ a, b, breaches: [...bs].map((id) => byId.get(id)!.label), strength: bs.size >= 2 ? "corroborated" : "single-breach" })
  }
  const groups = new Map<string, string[]>()
  for (const x of parent.keys()) groups.set(find(x), [...(groups.get(find(x)) || []), x])
  const clusters: IdentityCluster[] = []
  for (const ids of groups.values()) {
    if (ids.length < 2) continue
    const set = new Set(ids)
    const ls = links.filter((l) => set.has(l.a))
    const members = ids
      .map((id) => byId.get(id)!)
      .sort((x, y) => ["email", "username", "person", "phone"].indexOf(x.type) - ["email", "username", "person", "phone"].indexOf(y.type) || x.value.localeCompare(y.value))
      .map((n) => ({ id: n.id, type: n.type, value: n.value, label: n.label }))
    const id = createHash("sha256").update([...ids].sort().join("|")).digest("hex").slice(0, 16)
    clusters.push({
      id,
      label: members.slice(0, 3).map((m) => m.value).join(" · ") + (members.length > 3 ? ` +${members.length - 3}` : ""),
      confidence: ls.some((l) => l.strength === "corroborated") ? "corroborated" : "single-breach",
      members,
      links: ls,
      breaches: [...new Set(ls.flatMap((l) => l.breaches))].sort(),
    })
  }
  clusters.sort((a, b) => (a.confidence === b.confidence ? b.members.length - a.members.length : a.confidence === "corroborated" ? -1 : 1))
  return { clusters, stats: { breachNodes: anchors.size, anchoredPairs: pairs.size, ambiguousEdges: ambiguous } }
}

/** Write candidates into the graph as `note` nodes ("identity candidate") linked to each member. */
export function commitIdentities(graph: IntelGraph, clusters: IdentityCluster[]): ReturnType<typeof mergeInto> {
  const nodes: NodeInput[] = []
  const edges: EdgeInput[] = []
  for (const c of clusters) {
    const v = `identity candidate ${c.id}`
    nodes.push({ type: "note", value: v, label: `Identity candidate: ${c.label}`, source: "transform", props: { confidence: c.confidence, members: String(c.members.length), breaches: c.breaches.join(", ").slice(0, 1500), method: "breach co-occurrence (sd.BreachToIdentity) — a lead, not an identification" } })
    for (const m of c.members) {
      const n = c.links.filter((l) => l.a === m.id || l.b === m.id).flatMap((l) => l.breaches)
      edges.push({ source: nodeId("note", v), target: m.id, label: `candidate member (${new Set(n).size} breach${new Set(n).size === 1 ? "" : "es"})`, origin: "transform", props: { via: "sd.BreachToIdentity" } })
    }
  }
  return mergeInto(graph, nodes, edges)
}
