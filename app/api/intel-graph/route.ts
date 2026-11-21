/**
 * /api/intel-graph — Singular/ty native intel graph (hub-token gated, fail closed).
 * GET  → graph (nodes/edges) + stats
 * POST → { action: import-tumbleweed | import-json | import-sql | import-osint | import-iky |
 *          add-node | link | set-lane | delete-node | crosslink | transform | fanout | clear }
 * fanout: { id } or { selector } → every applicable connector transform, merged + cross-linked.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { isLane, isNodeType, nodeId, type IntelGraph } from "@/lib/intel-graph/model"
import { crossLink, emptyGraph, mergeInto, removeNode, setLane } from "@/lib/intel-graph/merge"
import { loadIntelGraph, saveIntelGraph } from "@/lib/intel-graph/store"
import { commitIdentities, correlateIdentities } from "@/lib/intel-graph/identity"
import { buildTimeline, TIMELINE_KINDS, type TimelineKind } from "@/lib/intel-graph/timeline"
import {
  importDbSearchJson,
  importDbSearchSql,
  importIkyTask,
  importOsintSeed,
  importTumbleweed,
  type ImportResult,
} from "@/lib/intel-graph/importers"
import { applyTransformToGraph } from "@/lib/intel-graph/service"
import { fanOut } from "@/lib/intel-graph/fanout"
import { classifySelector } from "@/lib/intel-graph/model"

const SURFACE = "intel-graph"

function stats(g: IntelGraph) {
  const byType: Record<string, number> = {}
  const bySource: Record<string, number> = {}
  const byLane: Record<string, number> = {}
  for (const n of g.nodes) {
    byType[n.type] = (byType[n.type] || 0) + 1
    byLane[n.lane] = (byLane[n.lane] || 0) + 1
    for (const s of n.sources) bySource[s] = (bySource[s] || 0) + 1
  }
  const multiSource = g.nodes.filter((n) => n.sources.length > 1).length
  return { nodes: g.nodes.length, edges: g.edges.length, byType, bySource, byLane, multiSource }
}

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const g = loadIntelGraph()
  return NextResponse.json({ ok: true, graph: g, stats: stats(g) })
}

async function applyImport(r: ImportResult) {
  if (!r.ok) return NextResponse.json(r, { status: r.status || 400 })
  const merged = mergeInto(loadIntelGraph(), r.nodes, r.edges)
  const linked = crossLink(merged.graph)
  saveIntelGraph(linked.graph)
  return NextResponse.json({
    ok: true,
    note: r.note,
    addedNodes: merged.addedNodes + linked.addedNodes,
    mergedNodes: merged.mergedNodes,
    addedEdges: merged.addedEdges + linked.addedEdges,
    stats: stats(linked.graph),
  })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(b.action || "")
  try {
    switch (action) {
      case "import-tumbleweed":
        return applyImport(importTumbleweed({ minMentions: Number(b.minMentions ?? 0), limit: Number(b.limit ?? 5000) }))
      case "import-json":
        return applyImport(
          importDbSearchJson({
            docId: String(b.docId || ""),
            expression: String(b.expression || "$"),
            type: b.type ? String(b.type) : "auto",
            valueKey: b.valueKey ? String(b.valueKey) : undefined,
            labelKey: b.labelKey ? String(b.labelKey) : undefined,
          }),
        )
      case "import-sql":
        return applyImport(
          await importDbSearchSql({
            sql: String(b.sql || ""),
            dialect: (b.dialect as "auto" | "postgres" | "sqlite") || "auto",
            params: Array.isArray(b.params) ? b.params : [],
            valueColumn: String(b.valueColumn || ""),
            type: b.type ? String(b.type) : "auto",
            linkColumn: b.linkColumn ? String(b.linkColumn) : undefined,
            linkType: b.linkType ? String(b.linkType) : "auto",
            edgeLabel: b.edgeLabel ? String(b.edgeLabel) : undefined,
          }),
        )
      case "import-osint":
        return applyImport(await importOsintSeed(String(b.selector || "")))
      case "import-iky":
        return applyImport(await importIkyTask(String(b.task || "")))
      case "add-node": {
        const type = b.type
        const value = String(b.value || "").trim()
        if (!isNodeType(type) || !value) return NextResponse.json({ ok: false, error: "type_and_value_required" }, { status: 400 })
        return applyImport({ ok: true, nodes: [{ type, value, label: b.label ? String(b.label) : undefined, source: "manual" }], edges: [] })
      }
      case "link": {
        const g = loadIntelGraph()
        const s = String(b.source || "")
        const t = String(b.target || "")
        if (!g.nodes.some((n) => n.id === s) || !g.nodes.some((n) => n.id === t)) return NextResponse.json({ ok: false, error: "node_not_found" }, { status: 404 })
        const r = mergeInto(g, [], [{ source: s, target: t, label: String(b.label || "related"), origin: "manual" }])
        saveIntelGraph(r.graph)
        return NextResponse.json({ ok: true, addedEdges: r.addedEdges, stats: stats(r.graph) })
      }
      case "set-lane": {
        if (!isLane(b.lane)) return NextResponse.json({ ok: false, error: "invalid_lane" }, { status: 400 })
        const g = setLane(loadIntelGraph(), String(b.id || ""), b.lane)
        if (!g) return NextResponse.json({ ok: false, error: "node_not_found" }, { status: 404 })
        saveIntelGraph(g)
        return NextResponse.json({ ok: true, stats: stats(g) })
      }
      case "delete-node": {
        const g = removeNode(loadIntelGraph(), String(b.id || ""))
        saveIntelGraph(g)
        return NextResponse.json({ ok: true, stats: stats(g) })
      }
      case "crosslink": {
        const r = crossLink(loadIntelGraph())
        saveIntelGraph(r.graph)
        return NextResponse.json({ ok: true, addedEdges: r.addedEdges, addedNodes: r.addedNodes, stats: stats(r.graph) })
      }
      case "transform": {
        const g = loadIntelGraph()
        const id = String(b.id || (isNodeType(b.type) && b.value ? nodeId(b.type, String(b.value)) : ""))
        const r = await applyTransformToGraph(g, id, String(b.transform || ""), {}, b.operator ? String(b.operator) : undefined)
        if (!r.ok) return NextResponse.json(r, { status: r.status })
        saveIntelGraph(r.graph)
        return NextResponse.json({ ok: true, added: r.added, edges: r.edges, messages: r.messages, stats: stats(r.graph) })
      }
      case "fanout": {
        let g = loadIntelGraph()
        let id = String(b.id || "")
        const selector = String(b.selector || "").trim()
        if (!id && selector) {
          // New query: seed the selector (OSINT launcher links only), then fan out from it.
          const seed = await importOsintSeed(selector)
          if (!seed.ok) return NextResponse.json(seed, { status: seed.status || 400 })
          g = mergeInto(g, seed.nodes, seed.edges).graph
          id = nodeId(classifySelector(selector), selector)
        }
        const depth = Number(b.depth) === 1 ? 1 : 2
        const r = await fanOut(g, id, {
          depth,
          includeKeyed: b.includeKeyed !== false,
          includeNetwork: b.includeNetwork !== false,
          transforms: Array.isArray(b.transforms) ? b.transforms.map(String) : undefined,
          operator: b.operator ? String(b.operator) : undefined,
        })
        if (!r.ok) return NextResponse.json(r, { status: r.status })
        saveIntelGraph(r.graph)
        return NextResponse.json({ ok: true, id, added: r.added, edges: r.edges, results: r.results, stats: stats(r.graph) })
      }
      case "identities": {
        // Breach → identity candidates from breach data already in the graph (no network).
        const g = loadIntelGraph()
        const r = correlateIdentities(g, { minBreaches: Number(b.minBreaches) || 1 })
        if (b.commit === true) {
          const m = commitIdentities(g, r.clusters)
          saveIntelGraph(m.graph)
          return NextResponse.json({ ok: true, ...r, committed: { addedNodes: m.addedNodes, addedEdges: m.addedEdges }, stats: stats(m.graph) })
        }
        return NextResponse.json({ ok: true, ...r })
      }
      case "timeline": {
        const kinds = Array.isArray(b.kinds) ? b.kinds.map(String).filter((k): k is TimelineKind => (TIMELINE_KINDS as readonly string[]).includes(k)) : undefined
        const r = buildTimeline(loadIntelGraph(), { kinds, focus: b.focus ? String(b.focus) : undefined, from: b.from ? String(b.from) : undefined, to: b.to ? String(b.to) : undefined, limit: Number(b.limit) || undefined })
        return NextResponse.json({ ok: true, kinds: TIMELINE_KINDS, ...r })
      }
      case "clear": {
        if (b.confirm !== "clear") return NextResponse.json({ ok: false, error: "confirm_required", detail: 'send confirm:"clear"' }, { status: 400 })
        const g = emptyGraph()
        saveIntelGraph(g)
        return NextResponse.json({ ok: true, stats: stats(g) })
      }
      default:
        return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: "intel_graph_error", detail: (e as Error).message.slice(0, 300) }, { status: 500 })
  }
}
