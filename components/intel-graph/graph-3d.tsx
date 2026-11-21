"use client"

/**
 * 3D data-web view for the Singular/ty intel graph — deck.gl OrbitView (same deck.gl stack as GeoMap).
 * Layout is deterministic (lib/intel-graph/layout3d). Ghostlight palette.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useEffect, useMemo, useRef } from "react"
import { Deck, OrbitView } from "@deck.gl/core"
import { LineLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers"
import type { IntelGraph, IntelNode } from "@/lib/intel-graph/model"
import { layout3d } from "@/lib/intel-graph/layout3d"

export const TYPE_COLORS: Record<string, [number, number, number]> = {
  person: [255, 120, 160],
  organization: [120, 200, 255],
  username: [190, 140, 255],
  email: [255, 200, 90],
  phone: [255, 160, 80],
  domain: [90, 240, 200],
  url: [90, 200, 240],
  ip: [120, 255, 120],
  location: [255, 240, 120],
  technology: [160, 220, 255],
  program: [255, 90, 90],
  patent: [210, 210, 210],
  event: [255, 180, 220],
  signal: [100, 255, 255],
  document: [200, 170, 120],
  record: [170, 170, 200],
  vulnerability: [255, 60, 60],
  exploit: [255, 140, 0],
  breach: [230, 80, 255],
  certificate: [140, 255, 180],
  fingerprint: [255, 220, 200],
  note: [150, 150, 150],
}

export function Graph3D({
  graph,
  selectedId,
  onSelect,
  height = 560,
}: {
  graph: IntelGraph
  selectedId: string | null
  onSelect: (n: IntelNode | null) => void
  height?: number
}) {
  const host = useRef<HTMLDivElement>(null)
  const deckRef = useRef<InstanceType<typeof Deck> | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  const laid = useMemo(() => {
    const pos = layout3d(graph.nodes, graph.edges)
    const degree = new Map<string, number>()
    for (const e of graph.edges) {
      degree.set(e.source, (degree.get(e.source) || 0) + 1)
      degree.set(e.target, (degree.get(e.target) || 0) + 1)
    }
    const nodes = graph.nodes.map((n) => ({ n, p: pos.get(n.id) || [0, 0, 0], d: degree.get(n.id) || 0 }))
    const edges = graph.edges
      .map((e) => ({ e, a: pos.get(e.source), b: pos.get(e.target) }))
      .filter((x) => x.a && x.b) as Array<{ e: IntelGraph["edges"][number]; a: [number, number, number]; b: [number, number, number] }>
    return { nodes, edges }
  }, [graph])

  useEffect(() => {
    if (!host.current) return
    const deck = new Deck({
      parent: host.current,
      views: new OrbitView({ orbitAxis: "Y", fovy: 50 }),
      initialViewState: { target: [0, 0, 0], zoom: 0.6, rotationX: 15, rotationOrbit: 30, minZoom: -4, maxZoom: 6 },
      controller: true,
      width: "100%",
      height: "100%",
      style: { position: "absolute", left: "0", top: "0" },
      getTooltip: ({ object }: { object?: { n?: IntelNode } }) =>
        object?.n ? { text: `${object.n.type}: ${object.n.label}\nsources: ${object.n.sources.join(", ")}` } : null,
      onClick: (info: { object?: { n?: IntelNode } }) => onSelectRef.current(info.object?.n ?? null),
      layers: [],
    } as never)
    deckRef.current = deck
    return () => {
      deck.finalize()
      deckRef.current = null
    }
  }, [])

  useEffect(() => {
    const deck = deckRef.current
    if (!deck) return
    const sel = selectedId
    const neighborIds = new Set<string>()
    if (sel) for (const { e } of laid.edges) if (e.source === sel || e.target === sel) neighborIds.add(e.source), neighborIds.add(e.target)
    deck.setProps({
      layers: [
        new LineLayer({
          id: "edges",
          data: laid.edges,
          getSourcePosition: (d: (typeof laid.edges)[number]) => d.a,
          getTargetPosition: (d: (typeof laid.edges)[number]) => d.b,
          getColor: (d: (typeof laid.edges)[number]) =>
            sel && (d.e.source === sel || d.e.target === sel) ? [255, 220, 120, 230] : [80, 200, 255, d.e.origin === "tumbleweed" ? 60 : 110],
          getWidth: (d: (typeof laid.edges)[number]) => (sel && (d.e.source === sel || d.e.target === sel) ? 2.5 : 1),
          updateTriggers: { getColor: sel, getWidth: sel },
        }),
        new ScatterplotLayer({
          id: "nodes",
          data: laid.nodes,
          pickable: true,
          billboard: true,
          radiusUnits: "pixels",
          getPosition: (d: (typeof laid.nodes)[number]) => d.p,
          getRadius: (d: (typeof laid.nodes)[number]) => Math.min(4 + Math.sqrt(d.d) * 2, 18) + (d.n.id === sel ? 4 : 0),
          getFillColor: (d: (typeof laid.nodes)[number]) => {
            const c = TYPE_COLORS[d.n.type] || [200, 200, 200]
            const dim = sel && d.n.id !== sel && !neighborIds.has(d.n.id)
            return [c[0], c[1], c[2], dim ? 70 : d.n.sources.length > 1 ? 255 : 210]
          },
          stroked: true,
          getLineColor: (d: (typeof laid.nodes)[number]) => (d.n.sources.length > 1 ? [255, 255, 255, 220] : [0, 0, 0, 0]),
          lineWidthUnits: "pixels",
          getLineWidth: 1.5,
          updateTriggers: { getFillColor: sel, getRadius: sel },
        }),
        new TextLayer({
          id: "labels",
          data: laid.nodes.filter((x) => x.n.id === sel || neighborIds.has(x.n.id) || x.d >= 8),
          getPosition: (d: (typeof laid.nodes)[number]) => d.p,
          getText: (d: (typeof laid.nodes)[number]) => d.n.label.slice(0, 32),
          getSize: 11,
          getColor: [220, 240, 255, 230],
          getPixelOffset: [0, -14],
          billboard: true,
          fontFamily: "ui-monospace, monospace",
        }),
      ],
    })
  }, [laid, selectedId])

  return (
    <div
      className="relative overflow-hidden rounded border border-[color:var(--ghost-line)] bg-black"
      style={{ height }}
      data-testid="intel-graph-3d"
    >
      <div ref={host} className="absolute inset-0" />
      {graph.nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-[color:var(--ghost-dim)]" data-testid="intel-graph-empty">
          Graph is empty — import Tumbleweed, a DB-search result, or an OSINT seed.
        </div>
      )}
      <div className="pointer-events-none absolute bottom-1 left-2 font-mono text-[10px] text-[color:var(--ghost-faint)]">
        {graph.nodes.length} nodes · {graph.edges.length} edges · drag to orbit · scroll to zoom · white ring = multi-source
      </div>
    </div>
  )
}
