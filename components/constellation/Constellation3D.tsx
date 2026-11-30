"use client"

/**
 * 3D constellation tracker: companion "Mark Star" anchors over the 7×7 orthogonal lattice floor.
 * Placement comes from the server (lib/companion-ai/anchors.ts anchorPlacement):
 *   x = (col − 3) + 0.3·cos θ,  z = (row − 3) + 0.3·sin θ,  y = 1.5 · (at − firstAt) / P
 * The live "now" marker uses the same formula with the latest computed state; the dashed link to the latest anchor
 * is labelled with the return-to-self lattice distance (1 − cos(vector14)) / 2 returned by GET /api/companion/sigil.
 * Plain canvas projection (no extra deps). Drag = rotate, wheel = zoom. No decorative motion. HOLD_VYRNA_UNSYNC.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { RefreshIcon } from "@/components/ui/icons"
import type { SigilState } from "@/components/companion-ai/types"

type Placement = { id: string; x: number; y: number; z: number; onLattice: boolean }
type AnchorRow = {
  id: string
  at: number
  name: string
  model: string | null
  affect: SigilState["affect"]
  chord: string[]
  dominantHz: number | null
  cymatic: { grid: number; energy: number[]; sandFraction: number; symmetryMean: number } | null
  spiral: { theta: number; periodMs: number; recall: Array<{ logoform: string; theta: number; turnsAgo: number; score: number }> }
  lattice: { cell: { row: number; col: number; spiral: string; signal: string; value: number } | null; vector14: number[] }
  lane: { id: string; drift: number | null; calibrated: boolean } | null
  glyphs: string[]
  placement: Placement
}
type RecallRow = { anchorId: string; name: string; glyphs: string[]; lane: string | null; memories: string[]; setAt: number }
type Payload = { ok: boolean; error?: string; detail?: string; latest: SigilState | null; store: { initialized: boolean; count: number }; anchors: AnchorRow[]; recall: RecallRow | null; returnToSelf: { anchorId: string | null; source: string | null; distance: number | null } }

/** (1 − cos(a, b)) / 2 over the two measured 14-d lattice vectors; null if either is all-zero (same formula as the server). */
function latticeDistance(a: number[] | undefined, b: number[] | undefined): number | null {
  if (!a || !b || a.length !== b.length || !a.length) return null
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  if (!na || !nb) return null
  return Math.round(((1 - dot / Math.sqrt(na * nb)) / 2) * 10000) / 10000
}

/** Current state vs a selected star — measured values only; "—" where nothing was measured. */
function ComparePanel({ cur, star, refId }: { cur: SigilState | null; star: AnchorRow; refId: string | null }) {
  const curMem = new Set((cur?.spiral.points ?? []).map((p) => p.logoform))
  const starMem = new Set(star.spiral.recall.map((m) => m.logoform))
  const both = [...curMem].filter((m) => starMem.has(m))
  const onlyNow = [...curMem].filter((m) => !starMem.has(m))
  const onlyStar = [...starMem].filter((m) => !curMem.has(m))
  const d = latticeDistance(cur?.lattice.vector14, star.lattice.vector14)
  const row = (k: string, a: string, b: string) => (
    <div className="grid grid-cols-[72px_1fr_1fr] gap-2"><span className="text-[color:var(--ghost-faint)]">{k}</span><span>{a}</span><span>{b}</span></div>
  )
  return (
    <div className="space-y-1 border-t border-[color:var(--ghost-line)] pt-2" data-testid="compare-panel">
      <div className="ghost-label">Compare · now vs star</div>
      {row("", "now", "star")}
      {row("state", cur?.affect?.state ?? "—", star.affect?.state ?? "—")}
      {row("lane", cur?.lane ? `C³-L/${cur.lane.id}` : "—", star.lane ? `C³-L/${star.lane.id}` : "—")}
      {row("drift", cur?.lane?.drift != null ? String(cur.lane.drift) : "—", star.lane?.drift != null ? String(star.lane.drift) : "—")}
      {row("lattice", cur?.lattice.cell ? `(${cur.lattice.cell.row + 1},${cur.lattice.cell.col + 1})` : "—", star.lattice.cell ? `(${star.lattice.cell.row + 1},${star.lattice.cell.col + 1})` : "—")}
      <div>lattice distance now↔star: {d ?? "—"}{refId === star.id ? " · this star is the drift reference" : ""}</div>
      <div>recall set: {both.length} shared · {onlyNow.length} only now · {onlyStar.length} only star</div>
      {onlyStar.length ? <div className="text-[color:var(--ghost-faint)]">star-only: {onlyStar.slice(0, 6).join(" ")}</div> : null}
    </div>
  )
}

function PlateSvg({ c, px = 160 }: { c: NonNullable<AnchorRow["cymatic"]>; px?: number }) {
  const cell = px / c.grid
  const rects = []
  for (let j = 0; j < c.grid; j++)
    for (let i = 0; i < c.grid; i++) {
      const sand = Math.max(0, Math.min(1, (0.06 - (c.energy[j * c.grid + i] ?? 1)) / 0.04))
      if (sand > 0) rects.push(<rect key={j * c.grid + i} x={i * cell} y={j * cell} width={cell} height={cell} fillOpacity={sand} />)
    }
  return (
    <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} data-testid="anchor-image" role="img" aria-label="anchor cymatic plate">
      <rect width={px} height={px} fill="#050607" stroke="var(--ghost-line-strong)" />
      <g fill="rgba(226,232,238,0.92)">{rects}</g>
    </svg>
  )
}

export function Constellation3D() {
  const [data, setData] = useState<Payload | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [view, setView] = useState({ yaw: -0.6, pitch: 0.5, zoom: 46 })
  const ref = useRef<HTMLCanvasElement | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const screen = useRef<Array<{ id: string; sx: number; sy: number }>>([])

  const load = useCallback(async () => {
    try {
      const tok = typeof window !== "undefined" ? localStorage.getItem("hub-api-token") || "" : ""
      const r = await fetch("/api/companion/sigil", { cache: "no-store", headers: tok ? { authorization: `Bearer ${tok}` } : {} })
      const d = (await r.json()) as Payload
      if (!r.ok || !d.ok) throw new Error(d.detail || d.error || `HTTP ${r.status}`)
      setData(d)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const yScale = useMemo(() => {
    const maxY = Math.max(0, ...(data?.anchors ?? []).map((a) => a.placement.y))
    return maxY > 4 ? 4 / maxY : 1
  }, [data])

  const nowPos = useMemo(() => {
    const s = data?.latest
    if (!s || !data?.anchors.length) return null
    const first = Math.min(...data.anchors.map((a) => a.at))
    const col = s.lattice.cell ? s.lattice.cell.col : -1.5
    const row = s.lattice.cell ? s.lattice.cell.row : 3
    const th = s.spiral.now.theta
    return { x: col - 3 + 0.3 * Math.cos(th), z: row - 3 + 0.3 * Math.sin(th), y: (1.5 * Math.max(0, s.at - first)) / s.spiral.periodMs }
  }, [data])

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext("2d")
    if (!ctx) return
    const W = c.width, H = c.height
    const { yaw, pitch, zoom } = view
    const proj = (x: number, y: number, z: number) => {
      const yy = y * yScale - 1.5
      const x1 = x * Math.cos(yaw) - z * Math.sin(yaw)
      const z1 = x * Math.sin(yaw) + z * Math.cos(yaw)
      const y2 = yy * Math.cos(pitch) - z1 * Math.sin(pitch)
      const z2 = yy * Math.sin(pitch) + z1 * Math.cos(pitch)
      const f = 12 / (12 + z2)
      return { sx: W / 2 + x1 * zoom * f, sy: H / 2 - y2 * zoom * f, f }
    }
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = "#040506"
    ctx.fillRect(0, 0, W, H)
    const line = (a: { sx: number; sy: number }, b: { sx: number; sy: number }) => {
      ctx.beginPath()
      ctx.moveTo(a.sx, a.sy)
      ctx.lineTo(b.sx, b.sy)
      ctx.stroke()
    }
    // 7×7 lattice floor (cell centres at −3..3)
    ctx.strokeStyle = "rgba(196,206,216,0.16)"
    ctx.lineWidth = 1
    for (let k = 0; k <= 7; k++) {
      const v = k - 3.5
      line(proj(v, 0, -3.5), proj(v, 0, 3.5))
      line(proj(-3.5, 0, v), proj(3.5, 0, v))
    }
    // off-lattice column marker
    ctx.strokeStyle = "rgba(196,206,216,0.10)"
    line(proj(-4.5, 0, 0), proj(-4.5, 4, 0))
    const anchors = data?.anchors ?? []
    const pts = anchors.map((a) => ({ id: a.id, p: proj(a.placement.x, a.placement.y, a.placement.z), floor: proj(a.placement.x, 0, a.placement.z) }))
    // drop lines + chronological path
    ctx.strokeStyle = "rgba(196,206,216,0.18)"
    for (const q of pts) line(q.p, q.floor)
    ctx.strokeStyle = "rgba(196,206,216,0.45)"
    for (let i = 1; i < pts.length; i++) line(pts[i - 1].p, pts[i].p)
    // stars
    for (const q of pts) {
      ctx.fillStyle = q.id === sel ? "#ffffff" : "rgba(226,232,238,0.85)"
      const r = (q.id === sel ? 4.5 : 3) * q.p.f
      ctx.fillRect(q.p.sx - r, q.p.sy - r, 2 * r, 2 * r)
    }
    // now marker + return-to-self link
    if (nowPos && pts.length) {
      const n = proj(nowPos.x, nowPos.y, nowPos.z)
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = "rgba(226,232,238,0.6)"
      line(n, pts[pts.length - 1].p)
      ctx.setLineDash([])
      ctx.strokeStyle = "rgba(226,232,238,0.9)"
      ctx.strokeRect(n.sx - 5, n.sy - 5, 10, 10)
      ctx.fillStyle = "rgba(196,206,216,0.8)"
      ctx.font = "10px ui-monospace, monospace"
      ctx.fillText(`now · d ${data?.returnToSelf.distance ?? "—"}`, n.sx + 8, n.sy - 6)
    }
    screen.current = pts.map((q) => ({ id: q.id, sx: q.p.sx, sy: q.p.sy }))
  }, [data, view, sel, yScale, nowPos])

  const pick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = ref.current
    if (!c) return
    const b = c.getBoundingClientRect()
    const x = ((e.clientX - b.left) / b.width) * c.width, y = ((e.clientY - b.top) / b.height) * c.height
    let best: { id: string; d: number } | null = null
    for (const p of screen.current) {
      const d = Math.hypot(p.sx - x, p.sy - y)
      if (d < 10 && (!best || d < best.d)) best = { id: p.id, d }
    }
    return best?.id ?? null
  }
  const a = data?.anchors.find((x) => x.id === sel) ?? null
  const [actNote, setActNote] = useState("")
  const act = async (action: "recall" | "set_reference" | "recall_clear", id?: string) => {
    setActNote("")
    try {
      const tok = localStorage.getItem("hub-api-token") || ""
      const r = await fetch("/api/companion/sigil", { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ action, id }) })
      const d = await r.json().catch(() => ({}))
      setActNote(d.ok ? (action === "recall" ? "Recalled: the companion carries this star's snapshot into its next turns." : action === "recall_clear" ? "Recall cleared." : "Drift reference set to this star.") : `Refused: ${d.detail ?? d.error ?? `HTTP ${r.status}`}`)
      void load()
    } catch (e) {
      setActNote(`Refused: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className="grid min-h-0 gap-3 min-[1100px]:grid-cols-[minmax(0,1fr)_320px]">
      <section className="ghost-glass ghost-brackets flex min-h-[520px] flex-col overflow-hidden rounded-sm">
        <div className="ghost-titlebar flex h-9 shrink-0 items-center gap-2 px-3">
          <span className="ghost-label">Constellation · companion anchors</span>
          <span className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{data ? `${data.anchors.length} stars · ${data.store.initialized ? "encrypted store" : "store not initialised"}` : "…"}</span>
          <div className="flex-1" />
          <button type="button" className="ghost-btn" onClick={() => void load()}><RefreshIcon size={14} /> Refresh</button>
        </div>
        {err ? <div className="m-3 rounded-sm border border-[color:var(--ghost-danger)]/60 px-2 py-1 font-mono text-[11px] text-[color:var(--ghost-danger)]" role="alert">{err}</div> : null}
        <canvas
          ref={ref}
          width={900}
          height={560}
          className="block w-full flex-1 cursor-grab"
          data-testid="constellation-3d"
          onMouseDown={(e) => { drag.current = { x: e.clientX, y: e.clientY } }}
          onMouseUp={(e) => { const moved = drag.current && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 3; drag.current = null; if (!moved) setSel(pick(e) ?? null) }}
          onMouseLeave={() => { drag.current = null }}
          onMouseMove={(e) => {
            if (drag.current) {
              const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y
              drag.current = { x: e.clientX, y: e.clientY }
              setView((v) => ({ ...v, yaw: v.yaw + dx * 0.008, pitch: Math.max(-0.2, Math.min(1.45, v.pitch + dy * 0.008)) }))
            } else {
              const id = pick(e)
              if (id) setSel(id)
            }
          }}
          onWheel={(e) => setView((v) => ({ ...v, zoom: Math.max(18, Math.min(160, v.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) }))}
        />
        <div className="border-t border-[color:var(--ghost-line)] px-3 py-1.5 font-mono text-[10px] text-[color:var(--ghost-faint)]">
          floor = 7×7 lattice (rows spiral type, cols signals7) · x = col−3 + 0.3·cosθ · z = row−3 + 0.3·sinθ · height = 1.5 per spiral period{yScale < 1 ? ` (×${yScale.toFixed(2)} to fit)` : ""} · left column = off-lattice
        </div>
      </section>
      <aside className="ghost-glass ghost-brackets min-h-0 overflow-y-auto rounded-sm p-3 font-mono text-[11px] text-[color:var(--ghost-dim)]" data-testid="anchor-detail">
        {a ? (
          <div className="space-y-2">
            <div className="ghost-label">{a.name}</div>
            {a.cymatic ? <PlateSvg c={a.cymatic} /> : <div>no chord on this anchor</div>}
            <div>{new Date(a.at).toLocaleString()} · {a.model ?? "—"}</div>
            <div>{a.affect ? `${a.affect.state} · ${a.affect.quality} · tension ${a.affect.tension}` : "affect —"} <span className="text-[color:var(--ghost-faint)]">(computed, not felt)</span></div>
            <div>chord {a.chord.join(" ") || "—"} · {a.dominantHz ? `${a.dominantHz.toFixed(1)} Hz` : "—"}</div>
            <div>lattice {a.lattice.cell ? `(${a.lattice.cell.row + 1},${a.lattice.cell.col + 1}) ${a.lattice.cell.spiral} × ${a.lattice.cell.signal}` : "off-lattice"}</div>
            <div>lane {a.lane ? `C³-L/${a.lane.id} · drift ${a.lane.drift ?? "—"}${a.lane.calibrated ? "" : " (calibrating)"}` : "—"}</div>
            <div>spiral θ {a.spiral.theta} · {a.spiral.recall.length} recalled</div>
            <div className="flex flex-wrap gap-1">{a.glyphs.map((g, i) => <span key={i} className="ghost-chip">{g}</span>)}</div>
            {data?.returnToSelf.anchorId === a.id ? <div>drift reference ({data.returnToSelf.source}) · distance from now: {data.returnToSelf.distance ?? "—"}</div> : null}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button type="button" className="ghost-btn" data-on="true" onClick={() => void act("recall", a.id)} data-testid="star-recall">Recall</button>
              <button type="button" className="ghost-btn" onClick={() => void act("set_reference", a.id)} data-testid="star-reference">Set as anti-drift anchor</button>
              {data?.recall ? <button type="button" className="ghost-btn" onClick={() => void act("recall_clear")}>Clear recall</button> : null}
            </div>
            {actNote ? <div role="status">{actNote}</div> : null}
            {data?.recall ? <div className="text-[color:var(--ghost-faint)]">active recall: {data.recall.name}</div> : null}
            <ComparePanel cur={data?.latest ?? null} star={a} refId={data?.returnToSelf.anchorId ?? null} />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="ghost-label">Anchors</div>
            <div>{data?.anchors.length ? "Hover or click a star." : "No stars yet. Open /companion, send a message, open the sigil and press Mark Star."}</div>
            {data?.latest ? <div>live state: {data.latest.affect?.state ?? "—"} · {data.latest.lattice.cell ? `(${data.latest.lattice.cell.row + 1},${data.latest.lattice.cell.col + 1})` : "off-lattice"}</div> : <div>no computed state since hub start</div>}
          </div>
        )}
      </aside>
    </div>
  )
}
