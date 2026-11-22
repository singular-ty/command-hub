"use client"

/**
 * GlyphPad — draw a glyph inside a SignalFrame frame; strokes go to /api/signalframe/glyph
 * (GlyphSnap raster → SIGIL2VEC image identify). Pointer events (mouse / pen / touch).
 * The pad does not store drawings; the dataset lives in /glyphsnap.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useRef, useState, useCallback } from "react"
import type { Stroke, StrokePoint } from "@/lib/glyphsnap/types"

export type GlyphSubmit = { canvas: { w: number; h: number }; strokes: Stroke[] }

const SIZE = 160

export function GlyphPad({ onSubmit, busy, onClose }: { onSubmit: (g: GlyphSubmit) => void; busy?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const cur = useRef<{ stroke: Stroke; t0: number } | null>(null)

  const redraw = useCallback((all: Stroke[]) => {
    const c = ref.current
    const ctx = c?.getContext("2d")
    if (!c || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.strokeStyle = "rgba(230,240,255,0.92)"
    ctx.lineWidth = 3
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    for (const s of all) {
      ctx.beginPath()
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.stroke()
    }
  }, [])

  const pt = (e: React.PointerEvent): StrokePoint => {
    const r = ref.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * SIZE
    const y = ((e.clientY - r.top) / r.height) * SIZE
    return [x, y, Math.max(0, Math.round(performance.now() - (cur.current?.t0 ?? performance.now()))), e.pressure || 0.5]
  }

  return (
    <div className="mb-2 rounded-[2px] border border-[color:var(--ghost-line)] bg-black/40 p-2" data-glyph-pad>
      <div className="mb-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.14em] text-[color:var(--ghost-faint)]">
        <span>glyphsnap · sigil2vec-image</span>
        <button type="button" className="hover:text-[color:var(--ghost-ink)]" onClick={onClose} aria-label="Close glyph pad">
          close
        </button>
      </div>
      <div className="flex items-end gap-2">
        <canvas
          ref={ref}
          width={SIZE}
          height={SIZE}
          aria-label="Glyph drawing pad"
          className="touch-none rounded-[2px] border border-[color:var(--ghost-line-strong)] bg-black"
          style={{ width: SIZE, height: SIZE }}
          onPointerDown={(e) => {
            e.stopPropagation()
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
            const pointerType = (["pen", "touch", "mouse"].includes(e.pointerType) ? e.pointerType : "unknown") as Stroke["pointerType"]
            cur.current = { stroke: { pointerType, points: [] }, t0: performance.now() }
            cur.current.stroke.points.push(pt(e))
          }}
          onPointerMove={(e) => {
            if (!cur.current) return
            cur.current.stroke.points.push(pt(e))
            redraw([...strokes, cur.current.stroke])
          }}
          onPointerUp={() => {
            if (!cur.current) return
            const next = [...strokes, cur.current.stroke]
            cur.current = null
            setStrokes(next)
            redraw(next)
          }}
        />
        <div className="flex flex-col gap-1">
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              setStrokes([])
              redraw([])
            }}
            disabled={!strokes.length || busy}
          >
            Clear
          </button>
          <button
            type="button"
            className="ghost-btn"
            data-on="true"
            onClick={() => onSubmit({ canvas: { w: SIZE, h: SIZE }, strokes })}
            disabled={!strokes.length || busy}
          >
            {busy ? "Identifying…" : "Identify"}
          </button>
          <span className="font-mono text-[9px] text-[color:var(--ghost-faint)]">
            {strokes.length} stroke{strokes.length === 1 ? "" : "s"} · not stored
          </span>
        </div>
      </div>
    </div>
  )
}
