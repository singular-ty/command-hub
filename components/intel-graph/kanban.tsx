"use client"

/**
 * Kanban board view of the intel graph: lead → investigating → confirmed → dismissed.
 * Drag cards between lanes; the lane persists server-side (/api/intel-graph set-lane).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { KANBAN_LANES, type IntelGraph, type IntelNode, type KanbanLane } from "@/lib/intel-graph/model"
import { TYPE_COLORS } from "./graph-3d"

const LANE_LABEL: Record<KanbanLane, string> = { lead: "Leads", investigating: "Investigating", confirmed: "Confirmed", dismissed: "Dismissed" }
const CAP = 150

export function KanbanBoard({
  graph,
  filter,
  selectedId,
  onSelect,
  onMove,
}: {
  graph: IntelGraph
  filter: (n: IntelNode) => boolean
  selectedId: string | null
  onSelect: (n: IntelNode) => void
  onMove: (id: string, lane: KanbanLane) => void
}) {
  const degree = new Map<string, number>()
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1)
    degree.set(e.target, (degree.get(e.target) || 0) + 1)
  }
  return (
    <div className="grid gap-2 md:grid-cols-4" data-testid="intel-graph-kanban">
      {KANBAN_LANES.map((lane) => {
        const cards = graph.nodes.filter((n) => n.lane === lane && filter(n)).sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0))
        return (
          <div
            key={lane}
            className="flex min-h-[20rem] flex-col rounded border border-[color:var(--ghost-line)] bg-black/60"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("text/intel-node")
              if (id) onMove(id, lane)
            }}
            data-testid={`kanban-lane-${lane}`}
          >
            <div className="flex items-center justify-between border-b border-[color:var(--ghost-line)] px-2 py-1">
              <span className="ghost-label">{LANE_LABEL[lane]}</span>
              <span className="font-mono text-[10px] text-[color:var(--ghost-dim)]">{cards.length}</span>
            </div>
            <div className="flex-1 space-y-1 overflow-auto p-1.5" style={{ maxHeight: 560 }}>
              {cards.slice(0, CAP).map((n) => {
                const c = TYPE_COLORS[n.type] || [200, 200, 200]
                return (
                  <button
                    type="button"
                    key={n.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/intel-node", n.id)}
                    onClick={() => onSelect(n)}
                    className={`ghost-glass block w-full p-1.5 text-left text-[11px] ${selectedId === n.id ? "is-active" : ""}`}
                    style={{ borderLeft: `3px solid rgb(${c[0]},${c[1]},${c[2]})` }}
                    data-testid="kanban-card"
                  >
                    <div className="truncate text-[color:var(--ghost-ink)]">{n.label}</div>
                    <div className="flex flex-wrap gap-1 font-mono text-[9px] text-[color:var(--ghost-dim)]">
                      <span>{n.type}</span>
                      <span>· {degree.get(n.id) || 0} links</span>
                      <span>· {n.sources.join("+")}</span>
                    </div>
                  </button>
                )
              })}
              {cards.length > CAP && <div className="px-1 text-[10px] text-[color:var(--ghost-faint)]">+{cards.length - CAP} more (narrow the filter)</div>}
              {cards.length === 0 && <div className="px-1 text-[10px] text-[color:var(--ghost-faint)]">empty</div>}
              {lane === "lead" && (
                <select
                  className="ghost-input mt-1 !text-[10px]"
                  value=""
                  onChange={(e) => selectedId && e.target.value && onMove(selectedId, e.target.value as KanbanLane)}
                  aria-label="Move selected card"
                  data-testid="kanban-move-select"
                >
                  <option value="">move selected to…</option>
                  {KANBAN_LANES.map((l) => (
                    <option key={l} value={l}>
                      {LANE_LABEL[l]}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
