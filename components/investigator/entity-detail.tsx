"use client"

/**
 * Zoomed entity dossier: card facts + sources (retrieved ET) on the left, a radial ego-graph of the
 * entity's one-hop neighborhood in the middle (click a neighbor to walk the graph), and the
 * connection ledger + linked timeline on the right.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { COLUMN_LABEL, EVIDENCE_HINT, formatET, type InvestigatorCase } from "@/lib/investigator/model"
import { ConfidenceBar, KIND_RGB, KindIcon, StateBadge, rgb } from "./kinds"

export function EntityDetail({ c, id, onWalk }: { c: InvestigatorCase; id: string; onWalk: (id: string) => void }) {
  const e = c.entities.find((x) => x.id === id)
  if (!e) return <div className="text-[11px] text-[color:var(--ghost-faint)]">Select a card.</div>
  const byId = new Map(c.entities.map((x) => [x.id, x]))
  const links = c.connections.filter((k) => k.from === id || k.to === id)
  const neighbors = links.map((k) => ({ k, other: byId.get(k.from === id ? k.to : k.from)!, out: k.from === id })).filter((x) => x.other)
  const dense = neighbors.length > 12
  const W = 640
  const H = dense ? 560 : 440
  const cx = W / 2
  const cy = H / 2
  const R = Math.min(W, H) / 2 - 70
  const tl = c.timeline.filter((t) => t.entityId === id).sort((a, b) => a.at.localeCompare(b.at))
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(260px,1fr)_minmax(420px,1.6fr)_minmax(260px,1fr)]" data-testid="entity-detail">
      <section className="ghost-glass space-y-2 p-3 text-[11px]">
        <div className="flex items-center gap-2">
          <KindIcon kind={e.kind} size={18} />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[color:var(--ghost-ink)]">{e.label}</div>
            <div className="font-mono text-[10px] text-[color:var(--ghost-dim)]">
              {e.kind} · {COLUMN_LABEL[e.column]} · <span className="select-all">{e.id}</span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StateBadge state={e.state} />
          <ConfidenceBar value={e.confidence} width={90} />
        </div>
        <p className="text-[10px] italic text-[color:var(--ghost-faint)]">{EVIDENCE_HINT[e.state]}</p>
        {e.summary && <p className="leading-relaxed text-[color:var(--ghost-ink)]">{e.summary}</p>}
        {Object.keys(e.attrs).length > 0 && (
          <table className="w-full font-mono text-[10px]">
            <tbody>
              {Object.entries(e.attrs).map(([k, v]) => (
                <tr key={k} className="border-t border-[color:var(--ghost-line)]">
                  <td className="py-0.5 pr-2 align-top text-[color:var(--ghost-dim)]">{k}</td>
                  <td className="py-0.5 break-all text-[color:var(--ghost-ink)]">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div>
          <div className="ghost-label mb-1">Sources</div>
          <ol className="space-y-1">
            {e.sources.map((s, i) => (
              <li key={s.url} className="leading-tight">
                <span className="font-mono text-[9px] text-[color:var(--ghost-faint)]">[{i + 1}]</span>{" "}
                <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-[color:var(--ghost-accent)] hover:underline break-all">
                  {s.title || s.url}
                </a>
                <div className="font-mono text-[9px] text-[color:var(--ghost-faint)]">retrieved {formatET(s.retrievedAt)}</div>
              </li>
            ))}
            {!e.sources.length && <li className="text-[color:var(--ghost-faint)]">No source — treat as a lead.</li>}
          </ol>
        </div>
        <div className="font-mono text-[9px] text-[color:var(--ghost-faint)]">
          observed {formatET(e.observedAt)} · added {formatET(e.createdAt)} · updated {formatET(e.updatedAt)}
        </div>
      </section>

      <section className="ghost-glass relative p-1" data-testid="ego-graph">
        <div className="ghost-label absolute left-2 top-1">Neighborhood · {neighbors.length} link{neighbors.length === 1 ? "" : "s"}{dense ? " · labels in ledger / hover" : ""}</div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" style={{ minHeight: 380 }}>
          <circle cx={cx} cy={cy} r={R} fill="none" stroke="rgba(120,200,255,0.08)" strokeDasharray="2 6" />
          <circle cx={cx} cy={cy} r={R * 0.5} fill="none" stroke="rgba(120,200,255,0.05)" />
          {neighbors.map(({ k, other, out }, i) => {
            const a = (i / Math.max(neighbors.length, 1)) * Math.PI * 2 - Math.PI / 2
            const r = dense && i % 2 ? R * 0.66 : R
            const x = cx + Math.cos(a) * r
            const y = cy + Math.sin(a) * r
            const col = KIND_RGB[other.kind]
            return (
              <g key={k.id} className="cursor-pointer" onClick={() => onWalk(other.id)}>
                <line x1={cx} y1={cy} x2={x} y2={y} stroke="var(--ghost-accent)" strokeOpacity={0.55} strokeDasharray={k.state === "INFERRED" || k.state === "UNVERIFIED" ? "4 3" : undefined} />
                <title>{`${out ? "" : "← "}${k.label}${out ? " →" : ""} ${other.label} (${k.state}, ${k.confidence.toFixed(2)})`}</title>
                {!dense && <text x={(cx + x) / 2} y={(cy + y) / 2 - 3} textAnchor="middle" fontSize={9} className="font-mono" fill="rgba(200,220,255,0.85)" stroke="black" strokeWidth={3} paintOrder="stroke">
                  {out ? `${k.label} →` : `← ${k.label}`}
                </text>}
                <circle cx={x} cy={y} r={9} fill={rgb(col, 0.18)} stroke={rgb(col)} />
                <text x={x + (dense ? (x >= cx ? 13 : -13) : 0)} y={dense ? y + 3 : y + (y > cy ? 22 : -14)} textAnchor={dense ? (x >= cx ? "start" : "end") : "middle"} fontSize={dense ? 9 : 10} fill="var(--ghost-ink)" stroke="black" strokeWidth={3} paintOrder="stroke">
                  {other.label.length > 26 ? other.label.slice(0, 25) + "…" : other.label}
                </text>
              </g>
            )
          })}
          <circle cx={cx} cy={cy} r={22} fill={rgb(KIND_RGB[e.kind], 0.2)} stroke={rgb(KIND_RGB[e.kind])} strokeWidth={2} />
          <text x={cx} y={cy + 40} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--ghost-ink)" stroke="black" strokeWidth={3} paintOrder="stroke">
            {e.label}
          </text>
        </svg>
      </section>

      <section className="ghost-glass space-y-2 p-3 text-[11px]">
        <div className="ghost-label">Connection ledger</div>
        <ul className="space-y-1">
          {neighbors.map(({ k, other, out }) => (
            <li key={k.id} className="flex items-center gap-1.5">
              <KindIcon kind={other.kind} size={11} />
              <button type="button" className="min-w-0 flex-1 truncate text-left hover:text-[color:var(--ghost-accent)]" onClick={() => onWalk(other.id)}>
                <span className="font-mono text-[9.5px] text-[color:var(--ghost-dim)]">{out ? `${k.label} →` : `← ${k.label}`}</span> {other.label}
              </button>
              <StateBadge state={k.state} compact />
            </li>
          ))}
          {!neighbors.length && <li className="text-[color:var(--ghost-faint)]">No connections yet (press C on the board to link).</li>}
        </ul>
        <div className="ghost-label pt-2">Linked timeline (ET)</div>
        <ul className="space-y-1">
          {tl.map((t) => (
            <li key={t.id}>
              <span className="font-mono text-[10px] text-[color:var(--ghost-accent)]">{formatET(t.at, false)}</span> {t.title}
            </li>
          ))}
          {!tl.length && <li className="text-[color:var(--ghost-faint)]">—</li>}
        </ul>
      </section>
    </div>
  )
}
