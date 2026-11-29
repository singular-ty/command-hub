/**
 * Spiderweb vibration graph: nodes = spiral-memory entries (one embedder), edges where latticeResonance ≥ θ
 * (HR_RESONANCE_THRESHOLD, default 0.62). pluck(node, energy) spreads energy along edges: e' = e × decay × weight
 * (HR_VIBRATION_DECAY default 0.5), at most HR_VIBRATION_HOPS (default 3) hops, dropped below 1e-3. Max energy wins
 * per node. Returns the activated subgraph. Graph built over the newest `limit` entries (O(n²), default 400).
 * USER-ORIGINATED (spiderweb vibration): Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import { latticeResonance, type LatticeCoord } from "./lattice"

export type VibNode = { id: string; vector: number[]; lattice: LatticeCoord; logoform?: string; text?: string }
const envNum = (k: string, d: number) => {
  const n = Number(process.env[k])
  return Number.isFinite(n) && process.env[k]?.trim() ? n : d
}

export function vibrationParams() {
  return { threshold: envNum("HR_RESONANCE_THRESHOLD", 0.62), decay: envNum("HR_VIBRATION_DECAY", 0.5), hops: Math.max(0, Math.floor(envNum("HR_VIBRATION_HOPS", 3))) }
}

export function buildEdges(nodes: VibNode[], threshold: number) {
  const edges: Array<{ a: string; b: string; w: number }> = []
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      if (nodes[i].vector.length !== nodes[j].vector.length) continue
      const w = latticeResonance(nodes[i], nodes[j]).score
      if (w >= threshold) edges.push({ a: nodes[i].id, b: nodes[j].id, w })
    }
  return edges
}

export function pluck(nodes: VibNode[], startId: string, energy = 1, p = vibrationParams()) {
  const edges = buildEdges(nodes, p.threshold)
  const adj = new Map<string, Array<{ to: string; w: number }>>()
  for (const e of edges) {
    ;(adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push({ to: e.b, w: e.w })
    ;(adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push({ to: e.a, w: e.w })
  }
  if (!nodes.some((n) => n.id === startId)) return { ok: false as const, error: "unknown node", params: p, activated: [], edges: [] }
  const best = new Map<string, { energy: number; hop: number }>([[startId, { energy, hop: 0 }]])
  let frontier = [startId]
  for (let hop = 1; hop <= p.hops && frontier.length; hop++) {
    const next: string[] = []
    for (const id of frontier) {
      const e0 = best.get(id)!.energy
      for (const { to, w } of adj.get(id) ?? []) {
        const e = e0 * p.decay * w
        if (e < 1e-3) continue
        if ((best.get(to)?.energy ?? 0) < e) {
          best.set(to, { energy: Math.round(e * 10000) / 10000, hop })
          next.push(to)
        }
      }
    }
    frontier = next
  }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const activated = [...best.entries()].map(([id, v]) => ({ id, ...v, logoform: byId.get(id)?.logoform, spiral: byId.get(id)?.lattice.spiral })).sort((a, b) => b.energy - a.energy)
  const ids = new Set(best.keys())
  return { ok: true as const, params: p, activated, edges: edges.filter((e) => ids.has(e.a) && ids.has(e.b)), totalEdges: edges.length }
}
