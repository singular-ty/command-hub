"use client"

/**
 * Ops-style Kanban entity board with a live connections layer.
 * Semantic zoom: "overview" (dense chips, counts, edges only) ↔ "board" (full cards: kind, evidence
 * state, confidence, sources, timestamps ET). Hover/select a card to light up its neighborhood;
 * everything else dims. Drag a card to another column to move it.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BOARD_COLUMNS, COLUMN_LABEL, formatET, neighborhood, type BoardColumn, type Entity, type InvestigatorCase } from "@/lib/investigator/model"
import { ConfidenceBar, KIND_RGB, KindIcon, StateBadge, rgb } from "./kinds"

type Pt = { x: number; y: number; w: number; h: number }

export function EntityBoard({
  c,
  zoom,
  selectedId,
  hoverId,
  linkFrom,
  onSelect,
  onHover,
  onOpen,
  onMove,
}: {
  c: InvestigatorCase
  zoom: "overview" | "board"
  selectedId: string | null
  hoverId: string | null
  linkFrom: string | null
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
  onOpen: (id: string) => void
  onMove: (id: string, col: BoardColumn) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const cardRefs = useRef(new Map<string, HTMLElement>())
  const [pts, setPts] = useState<Map<string, Pt>>(new Map())
  const [size, setSize] = useState({ w: 0, h: 0 })
  const focus = hoverId || selectedId
  const nb = useMemo(() => (focus ? neighborhood(c, focus) : null), [c, focus])
  const degree = useMemo(() => {
    const d = new Map<string, number>()
    for (const k of c.connections) {
      d.set(k.from, (d.get(k.from) || 0) + 1)
      d.set(k.to, (d.get(k.to) || 0) + 1)
    }
    return d
  }, [c.connections])

  const measure = useCallback(() => {
    const h = host.current
    if (!h) return
    const hr = h.getBoundingClientRect()
    const m = new Map<string, Pt>()
    for (const [id, el] of cardRefs.current) {
      const r = el.getBoundingClientRect()
      if (!r.width) continue
      m.set(id, { x: r.left - hr.left + h.scrollLeft, y: r.top - hr.top + h.scrollTop, w: r.width, h: r.height })
    }
    setPts(m)
    setSize({ w: h.scrollWidth, h: h.scrollHeight })
  }, [])

  useLayoutEffect(() => {
    measure()
    const h = host.current
    if (!h) return
    const ro = new ResizeObserver(measure)
    ro.observe(h)
    const cols = h.querySelectorAll("[data-col-scroll]")
    cols.forEach((el) => el.addEventListener("scroll", measure, { passive: true }))
    return () => {
      ro.disconnect()
      cols.forEach((el) => el.removeEventListener("scroll", measure))
    }
  }, [measure, c, zoom])

  const edges = c.connections
    .map((k) => {
      const a = pts.get(k.from)
      const b = pts.get(k.to)
      if (!a || !b) return null
      const leftToRight = a.x <= b.x
      const sameCol = Math.abs(a.x - b.x) < 4
      const x1 = sameCol ? a.x + a.w : leftToRight ? a.x + a.w : a.x
      const x2 = sameCol ? b.x + b.w : leftToRight ? b.x : b.x + b.w
      const y1 = a.y + a.h / 2
      const y2 = b.y + b.h / 2
      const bend = sameCol ? 40 + Math.abs(y2 - y1) * 0.15 : Math.max(30, Math.abs(x2 - x1) * 0.4)
      const c1 = sameCol ? x1 + bend : leftToRight ? x1 + bend : x1 - bend
      const c2 = sameCol ? x2 + bend : leftToRight ? x2 - bend : x2 + bend
      const d = `M${x1},${y1} C${c1},${y1} ${c2},${y2} ${x2},${y2}`
      const lit = nb ? nb.edges.has(k.id) : false
      return { k, d, lit, mx: (x1 + 3 * c1 + 3 * c2 + x2) / 8, my: (y1 + y2) / 2 }
    })
    .filter(Boolean) as Array<{ k: InvestigatorCase["connections"][number]; d: string; lit: boolean; mx: number; my: number }>

  const colW = zoom === "overview" ? 168 : 236
  return (
    <div ref={host} className="relative overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/50" style={{ maxHeight: "calc(100vh - 230px)" }} data-testid="investigator-board" data-zoom={zoom}>
      <svg className="pointer-events-none absolute left-0 top-0 z-10" width={size.w} height={size.h} aria-hidden data-testid="connections-layer">
        <defs>
          <marker id="inv-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" fill="var(--ghost-accent)" />
          </marker>
        </defs>
        {edges.map(({ k, d, lit, mx, my }) => (
          <g key={k.id} opacity={nb ? (lit ? 1 : 0.07) : zoom === "overview" ? 0.55 : 0.32}>
            <path d={d} fill="none" stroke={lit ? "var(--ghost-accent)" : "rgba(160,190,255,0.8)"} strokeWidth={lit ? 1.8 : 1} strokeDasharray={k.state === "INFERRED" || k.state === "UNVERIFIED" ? "4 3" : undefined} markerEnd="url(#inv-arrow)" />
            {(lit || (!nb && zoom === "board")) && (
              <text x={mx} y={my - 3} textAnchor="middle" className="font-mono" fontSize={lit ? 10 : 8.5} fill={lit ? "var(--ghost-ink)" : "rgba(180,200,255,0.7)"} stroke="black" strokeWidth={3} paintOrder="stroke">
                {k.label}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="relative grid gap-3 p-2" style={{ gridTemplateColumns: `repeat(${BOARD_COLUMNS.length}, ${colW}px)` }}>
        {BOARD_COLUMNS.map((col) => {
          const cards = c.entities.filter((e) => e.column === col).sort((a, b) => b.confidence - a.confidence || (degree.get(b.id) || 0) - (degree.get(a.id) || 0))
          return (
            <section
              key={col}
              className="flex min-h-[18rem] flex-col rounded border border-[color:var(--ghost-line)] bg-black/70"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData("text/investigator-entity")
                if (id) onMove(id, col)
              }}
              data-testid={`column-${col}`}
              aria-label={COLUMN_LABEL[col]}
            >
              <header className="flex items-center justify-between border-b border-[color:var(--ghost-line)] px-2 py-1">
                <span className="ghost-label truncate">{COLUMN_LABEL[col]}</span>
                <span className="font-mono text-[10px] text-[color:var(--ghost-dim)]">{cards.length}</span>
              </header>
              <div className={`flex-1 ${zoom === "overview" ? "space-y-0.5 p-1" : "space-y-1.5 p-1.5"}`} data-col-scroll>
                {cards.map((e) => (
                  <Card
                    key={e.id}
                    e={e}
                    zoom={zoom}
                    deg={degree.get(e.id) || 0}
                    selected={selectedId === e.id}
                    dim={!!nb && !nb.nodes.has(e.id)}
                    linking={linkFrom === e.id}
                    refCb={(el) => (el ? cardRefs.current.set(e.id, el) : cardRefs.current.delete(e.id))}
                    onSelect={onSelect}
                    onHover={onHover}
                    onOpen={onOpen}
                  />
                ))}
                {cards.length === 0 && <div className="px-1 py-2 text-[10px] text-[color:var(--ghost-faint)]">—</div>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Card({
  e,
  zoom,
  deg,
  selected,
  dim,
  linking,
  refCb,
  onSelect,
  onHover,
  onOpen,
}: {
  e: Entity
  zoom: "overview" | "board"
  deg: number
  selected: boolean
  dim: boolean
  linking: boolean
  refCb: (el: HTMLElement | null) => void
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
  onOpen: (id: string) => void
}) {
  const kc = KIND_RGB[e.kind]
  const ring = selected ? "0 0 0 1px var(--ghost-accent), 0 0 14px rgba(120,200,255,0.25)" : linking ? "0 0 0 1px #ffbe50" : undefined
  const common = {
    ref: refCb,
    draggable: true,
    onDragStart: (ev: React.DragEvent) => ev.dataTransfer.setData("text/investigator-entity", e.id),
    onClick: () => onSelect(e.id),
    onDoubleClick: () => onOpen(e.id),
    onMouseEnter: () => onHover(e.id),
    onMouseLeave: () => onHover(null),
    "data-testid": "entity-card",
    "data-entity-id": e.id,
    "aria-selected": selected,
    role: "option" as const,
    tabIndex: -1,
  }
  if (zoom === "overview") {
    return (
      <div
        {...common}
        className="flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-[10px] transition-opacity"
        style={{ opacity: dim ? 0.22 : 1, boxShadow: ring, background: rgb(kc, 0.06), borderLeft: `2px solid ${rgb(kc)}` }}
        title={`${e.label} · ${e.state} · ${e.confidence.toFixed(2)}`}
      >
        <KindIcon kind={e.kind} size={10} />
        <span className="min-w-0 flex-1 truncate text-[color:var(--ghost-ink)]">{e.label}</span>
        <StateBadge state={e.state} compact />
      </div>
    )
  }
  return (
    <div
      {...common}
      className="ghost-glass cursor-pointer p-1.5 text-[11px] transition-opacity"
      style={{ opacity: dim ? 0.2 : 1, boxShadow: ring, borderLeft: `3px solid ${rgb(kc)}` }}
    >
      <div className="flex items-start gap-1.5">
        <KindIcon kind={e.kind} size={13} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-[color:var(--ghost-ink)]">{e.label}</div>
          {e.attrs.role && <div className="truncate text-[10px] text-[color:var(--ghost-dim)]">{e.attrs.role}</div>}
          {!e.attrs.role && e.value && e.value !== e.label && <div className="truncate font-mono text-[9.5px] text-[color:var(--ghost-dim)]">{e.value}</div>}
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <StateBadge state={e.state} />
        <ConfidenceBar value={e.confidence} />
      </div>
      <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-[color:var(--ghost-faint)]">
        <span>
          {e.kind} · {deg} link{deg === 1 ? "" : "s"} · {e.sources.length} src
        </span>
        <span>{formatET(e.observedAt || e.updatedAt, false)}</span>
      </div>
    </div>
  )
}
