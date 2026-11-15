/**
 * Test-only stroke generator for GlyphSnap pipeline tests (circle / cross / zigzag with seeded
 * jitter). Written only into per-test temp dirs; never into the operator's dataset, never shipped.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { Stroke } from "@/lib/glyphsnap/types"

export function lcg(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 0xffffffff) * 2 - 1
}

export function testStrokes(kind: "circle" | "cross" | "zigzag", seed: number): Stroke[] {
  const r = lcg(seed)
  const j = () => r() * 10
  const P = (x: number, y: number, t: number): [number, number, number, number] => [x + j(), y + j(), t, 0.5]
  if (kind === "circle")
    return [{ pointerType: "pen", points: Array.from({ length: 40 }, (_, i) => P(180 + 100 * Math.cos((i / 39) * 2 * Math.PI), 180 + 100 * Math.sin((i / 39) * 2 * Math.PI), i * 10)) }]
  if (kind === "cross")
    return [
      { pointerType: "touch", points: [P(70, 70, 0), P(180, 180, 50), P(290, 290, 100)] },
      { pointerType: "touch", points: [P(290, 70, 0), P(180, 180, 50), P(70, 290, 100)] },
    ]
  return [{ pointerType: "mouse", points: Array.from({ length: 5 }, (_, i) => P(70 + 55 * i, i % 2 ? 290 : 70, i * 20)) }]
}

export const capture = (label: string, kind: "circle" | "cross" | "zigzag", seed: number) => ({
  label,
  canvas: { w: 360, h: 360 },
  strokes: testStrokes(kind, seed),
})
