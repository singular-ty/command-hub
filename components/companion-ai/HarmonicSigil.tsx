"use client"

/**
 * Live harmonic sigil for the /companion header (replaces the presence orb).
 * Every mark is drawn from the latest computed state (lib/companion-ai/sigil.ts, docs/progress/COMPANION_SIGIL.md):
 *   plate     = cymatic sand pattern from the reply's chord (Kirchhoff plate energy grid, sand where E is low)
 *   spiral    = recalled spiral-memory entries at (θ = time-of-day phase, r = 1 + turnsAgo)
 *   waveform  = Σ aₖ·sin(2π fₖ t) of the chord's note frequencies; phase advances in real time, slowed so the
 *               dominant (root) frequency completes one cycle every 2 s (factor printed on the panel)
 *   lattice   = 7×7 spiral-type × signal grid of the reply's glyphs, current cell outlined
 * No decorative animation: the only motion is the waveform phase, and it stops under prefers-reduced-motion.
 * Affect is SIMULATED — computed state, not felt. HOLD_VYRNA_UNSYNC.
 */
import { useEffect, useRef, useState } from "react"
import { CloseIcon, SparklesIcon } from "@/components/ui/icons"
import type { SigilState } from "./types"

const WAVE_SECONDS_PER_ROOT_CYCLE = 2

function cssVar(el: Element | null, name: string, fallback: string) {
  if (!el || typeof window === "undefined") return fallback
  const v = getComputedStyle(el).getPropertyValue(name).trim()
  return v || fallback
}

/** Size the backing store to CSS px × devicePixelRatio so lines stay crisp on HiDPI screens. */
function fitDpr(c: HTMLCanvasElement, css: number) {
  const dpr = typeof window !== "undefined" ? Math.min(3, window.devicePixelRatio || 1) : 1
  const px = Math.round(css * dpr)
  if (c.width !== px) c.width = px
  if (c.height !== px) c.height = px
}

/**
 * Draw the cymatic plate: sand (low energy) bright on the panel background.
 * display=true → the 96×96 grid (expanded panel). Header icon → 32×32 grid with a wider, higher-contrast sand band.
 */
function drawPlate(c: HTMLCanvasElement, s: SigilState | null, display = false) {
  const ctx = c.getContext("2d")
  if (!ctx) return
  fitDpr(c, display ? 176 : 44)
  ctx.imageSmoothingEnabled = false
  const W = c.width
  const ink = cssVar(c, "--ghost-ink", "rgba(226,232,238,0.92)")
  const line = cssVar(c, "--ghost-line-strong", "rgba(196,206,216,0.32)")
  ctx.clearRect(0, 0, W, W)
  ctx.fillStyle = "#050607"
  ctx.fillRect(0, 0, W, W)
  const cym = display ? (s?.display ?? s?.cymatic) : s?.cymatic
  if (cym) {
    const N = cym.grid
    const cell = W / N
    const hi = display ? 0.06 : 0.1 // sand band upper edge (fraction of max energy); full sand at E <= 0.02
    ctx.fillStyle = ink
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const e = cym.energy[j * N + i] ?? 1
        const sand = Math.max(0, Math.min(1, (hi - e) / (hi - 0.02)))
        if (sand <= 0) continue
        ctx.globalAlpha = sand
        ctx.fillRect(i * cell, j * cell, Math.ceil(cell), Math.ceil(cell))
      }
    ctx.globalAlpha = 1
  } else {
    ctx.strokeStyle = line
    ctx.lineWidth = 1
    for (let k = 1; k < 4; k++) {
      ctx.beginPath()
      ctx.moveTo((k * W) / 4, 0)
      ctx.lineTo((k * W) / 4, W)
      ctx.moveTo(0, (k * W) / 4)
      ctx.lineTo(W, (k * W) / 4)
      ctx.stroke()
    }
  }
  ctx.strokeStyle = line
  ctx.strokeRect(0.5, 0.5, W - 1, W - 1)
}

function usePlate(ref: React.RefObject<HTMLCanvasElement | null>, s: SigilState | null, display = false) {
  useEffect(() => {
    if (ref.current) drawPlate(ref.current, s, display)
  }, [ref, s, display])
}

function Waveform({ s, width = 340, height = 64 }: { s: SigilState | null; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext("2d")
    if (!ctx) return
    const freqs = s?.frequenciesHz ?? []
    const amps = s?.amplitudes ?? []
    const ink = cssVar(c, "--ghost-ink", "rgba(226,232,238,0.92)")
    const line = cssVar(c, "--ghost-line", "rgba(196,206,216,0.14)")
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const fmin = freqs.length ? Math.min(...freqs) : 0
    const dom = s?.dominantHz ?? fmin
    const windowS = fmin ? 2 / fmin : 0 // two cycles of the lowest note across the canvas
    const slow = dom ? dom * WAVE_SECONDS_PER_ROOT_CYCLE : 1
    const ampSum = amps.reduce((a, b) => a + b, 0) || 1
    let raf = 0
    const t0 = performance.now()
    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height)
      ctx.strokeStyle = line
      ctx.beginPath()
      ctx.moveTo(0, height / 2)
      ctx.lineTo(width, height / 2)
      ctx.stroke()
      if (freqs.length) {
        const phaseT = reduce ? 0 : (now - t0) / 1000 / slow
        ctx.strokeStyle = ink
        ctx.lineWidth = 1.25
        ctx.beginPath()
        for (let x = 0; x <= width; x++) {
          const t = phaseT + (x / width) * windowS
          let y = 0
          for (let k = 0; k < freqs.length; k++) y += (amps[k] ?? 0.8) * Math.sin(2 * Math.PI * freqs[k] * t)
          const py = height / 2 - (y / ampSum) * (height / 2 - 3)
          if (x === 0) ctx.moveTo(x, py)
          else ctx.lineTo(x, py)
        }
        ctx.stroke()
      }
      if (!reduce && freqs.length) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [s, width, height])
  const dom = s?.dominantHz
  return (
    <div>
      <canvas ref={ref} width={width} height={height} className="block w-full" data-testid="sigil-waveform" aria-label="resonance waveform of the chord frequencies" />
      <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-faint)]">
        {s?.frequenciesHz.length ? `Σ aₖ sin(2π fₖ t) · ${s.frequenciesHz.map((f) => f.toFixed(1)).join(" / ")} Hz · time ÷${dom ? Math.round(dom * WAVE_SECONDS_PER_ROOT_CYCLE) : "—"}` : "no chord yet"}
      </div>
    </div>
  )
}

function Spiral({ s, size = 176 }: { s: SigilState | null; size?: number }) {
  const pts = s?.spiral.points ?? []
  const maxR = Math.max(2, ...pts.map((p) => 1 + p.turnsAgo))
  const scale = (size / 2 - 10) / maxR
  const cx = size / 2
  const guide: string[] = []
  // Archimedean guide r = 1 + turns, sampled from now backwards, rotated to the current phase
  const th0 = s?.spiral.now.theta ?? 0
  for (let k = 0; k <= 240; k++) {
    const turns = (k / 240) * (maxR - 1)
    const th = th0 - turns * 2 * Math.PI
    const r = (1 + turns) * scale
    guide.push(`${k ? "L" : "M"}${(cx + r * Math.cos(th)).toFixed(1)},${(cx - r * Math.sin(th)).toFixed(1)}`)
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block" data-testid="sigil-spiral" role="img" aria-label="Fourier time spiral with recalled memories">
      <rect width={size} height={size} fill="#050607" stroke="var(--ghost-line-strong)" />
      <path d={guide.join("")} fill="none" stroke="var(--ghost-line-strong)" strokeWidth={1} />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={cx + p.x * scale} cy={cx - p.y * scale} r={2 + 4 * Math.max(0, Math.min(1, p.score))} fill="none" stroke="var(--ghost-ink)" strokeWidth={1}>
            <title>{`${p.logoform} · score ${p.score} · ${p.turnsAgo.toFixed(2)} turns ago`}</title>
          </circle>
        </g>
      ))}
      {s ? <circle cx={cx + s.spiral.now.x * scale} cy={cx - s.spiral.now.y * scale} r={3} fill="var(--ghost-ink)"><title>now (r = 1)</title></circle> : null}
    </svg>
  )
}

function Lattice({ s }: { s: SigilState | null }) {
  const cells = s?.lattice.cells
  const max = cells ? Math.max(1e-9, ...cells.flat().map((v) => Math.abs(v))) : 1
  const cell = s?.lattice.cell
  return (
    <div data-testid="sigil-lattice">
      <div className="grid grid-cols-[repeat(7,14px)] gap-px">
        {Array.from({ length: 49 }, (_, k) => {
          const i = Math.floor(k / 7), j = k % 7
          const v = cells?.[i]?.[j] ?? 0
          const on = cell && cell.row === i && cell.col === j
          return <span key={k} title={s ? `${s.lattice.rows[i]} × ${s.lattice.cols[j]} = ${v}` : ""} className="block h-[14px] w-[14px]" style={{ background: `rgba(226,232,238,${(0.06 + 0.8 * (Math.abs(v) / max)).toFixed(2)})`, outline: on ? "1px solid var(--ghost-ink)" : "none", outlineOffset: 1 }} />
        })}
      </div>
      <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-faint)]">rows spiral type · cols signals7</div>
    </div>
  )
}

export function sigilMarker(s: SigilState | null): string {
  if (!s) return "state: — · no reply since hub start"
  const parts = [`state: ${s.affect?.state ?? "—"}`]
  if (s.affect) parts.push(`tension ${s.affect.tension.toFixed(2)}`)
  if (s.lane) parts.push(`lane C³-L/${s.lane.id}`)
  parts.push(s.lattice.cell ? `lattice (${s.lattice.cell.row + 1},${s.lattice.cell.col + 1})` : "lattice —")
  if (s.lane?.drift != null) parts.push(`drift ${s.lane.drift.toFixed(2)}${s.lane.calibrated ? "" : ` cal ${Math.min(s.lane.samples, 2 * s.lane.calibrationSamples)}/${2 * s.lane.calibrationSamples}`}`)
  if (s.dominantHz) parts.push(`${s.dominantHz.toFixed(1)} Hz`)
  return parts.join(" · ")
}

export function HarmonicSigil({ s, onMark, marking, markNote }: { s: SigilState | null; onMark: () => void; marking: boolean; markNote: string }) {
  const [open, setOpen] = useState(false)
  const small = useRef<HTMLCanvasElement | null>(null)
  const big = useRef<HTMLCanvasElement | null>(null)
  usePlate(small, s)
  usePlate(big, open ? s : null, true)
  useEffect(() => {
    if (open && big.current) drawPlate(big.current, s, true)
  }, [open, s])
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} className="block rounded-sm border border-[color:var(--ghost-line)] p-0.5 hover:border-[color:var(--ghost-line-strong)]" aria-expanded={open} aria-label="Harmonic sigil — open details" title={s ? `${s.chord.join(" ")} · ${s.affect?.quality ?? ""}` : "no computed state yet"} data-testid="harmonic-sigil">
        <canvas ref={small} width={44} height={44} className="block h-[44px] w-[44px]" data-testid="sigil-icon" />
      </button>
      {open ? (
        <div className="ghost-glass ghost-brackets absolute left-0 top-[52px] z-40 w-[min(92vw,560px)] rounded-sm p-3 shadow-xl" data-testid="sigil-panel">
          <div className="mb-2 flex items-center gap-2">
            <span className="ghost-label">Harmonic sigil</span>
            <span className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{s ? new Date(s.at).toLocaleTimeString() : ""} {s?.model ?? ""}</span>
            <div className="flex-1" />
            <button type="button" className="ghost-icon-btn" onClick={() => setOpen(false)} aria-label="Close"><CloseIcon size={14} /></button>
          </div>
          <div className="grid grid-cols-[176px_176px_minmax(0,1fr)] gap-3 max-[560px]:grid-cols-1">
            <div>
              <canvas ref={big} width={176} height={176} className="block h-[176px] w-[176px]" data-testid="sigil-plate" />
              <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-faint)]">{s?.cymatic ? `plate ${s.display?.grid ?? s.cymatic.grid}² ${s.chord.join(" ")} · sand ${(s.cymatic.sandFraction * 100).toFixed(1)}% · sym ${s.cymatic.symmetryMean.toFixed(2)}` : "no chord yet"}</div>
            </div>
            <div>
              <Spiral s={s} />
              <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-faint)]">{s ? `${s.spiral.points.length} recalled · period ${(s.spiral.periodMs / 3600000).toFixed(0)} h` : "spiral"}</div>
            </div>
            <div className="space-y-2 font-mono text-[11px] text-[color:var(--ghost-dim)]">
              <Lattice s={s} />
              <div>{s?.lattice.cell ? `${s.lattice.cell.spiral} × ${s.lattice.cell.signal} = ${s.lattice.cell.value}` : "no lattice cell (unclassified)"}</div>
              <div>{s?.affect ? `${s.affect.state} · ${s.affect.quality} · v ${s.affect.valence.toFixed(2)} · t ${s.affect.tension.toFixed(2)} · settled ${s.affect.settledness.toFixed(2)}` : "affect —"}</div>
              <div className="text-[10px] text-[color:var(--ghost-faint)]">computed state, not felt</div>
            </div>
          </div>
          <div className="mt-3"><Waveform s={s} /></div>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[10px] text-[color:var(--ghost-dim)]">
            <div>lane {s?.lane ? `C³-L/${s.lane.id} (${s.lane.how}${s.lane.score != null ? ` ${s.lane.score}` : ""})` : "—"}</div>
            <div>drift {s?.lane?.drift != null ? s.lane.drift : "—"}{s?.lane && !s.lane.calibrated ? " · calibrating" : s?.lane?.detected ? " · DRIFT" : ""}</div>
            <div>prompt resonance {s?.resonance.promptVector ?? "—"}</div>
            <div>return-to-self {s?.resonance.returnToSelf.attempted ? (s.resonance.returnToSelf.ok ? "retried · ok" : "retried · not ok") : "not needed"}</div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {(s?.glyphsOut ?? []).map((g, i) => <span key={i} className="ghost-chip font-mono" title="reply glyph (SIGIL2VEC logoform)">{g}</span>)}
            <div className="flex-1" />
            <a className="ghost-btn" href="/constellation">Constellation</a>
            <button type="button" className="ghost-btn" data-on="true" onClick={onMark} disabled={!s || marking} data-testid="mark-star"><SparklesIcon size={14} /> {marking ? "Marking…" : "Mark Star"}</button>
          </div>
          {markNote ? <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-dim)]" role="status">{markNote}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
