/**
 * Deterministic 3D force layout for the data-web view (no randomness: initial positions
 * come from an FNV hash of the node id, so the same graph always lays out the same way).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export interface LayoutNode {
  id: string
}
export interface LayoutEdge {
  source: string
  target: string
}
export type Vec3 = [number, number, number]

function fnv(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function layout3d(nodes: LayoutNode[], edges: LayoutEdge[], opts: { iterations?: number; radius?: number } = {}): Map<string, Vec3> {
  const n = nodes.length
  const R = opts.radius ?? Math.max(60, Math.cbrt(Math.max(n, 1)) * 40)
  const idx = new Map(nodes.map((x, i) => [x.id, i]))
  const pos = new Float64Array(n * 3)
  for (let i = 0; i < n; i++) {
    const h = fnv(nodes[i].id)
    const h2 = fnv(nodes[i].id + "#")
    const u = (h % 10000) / 10000
    const v = (h2 % 10000) / 10000
    const theta = 2 * Math.PI * u
    const phi = Math.acos(2 * v - 1)
    const r = R * (0.5 + ((h >>> 16) % 1000) / 2000)
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
    pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
    pos[i * 3 + 2] = r * Math.cos(phi)
  }
  const links: Array<[number, number]> = []
  for (const e of edges) {
    const a = idx.get(e.source)
    const b = idx.get(e.target)
    if (a !== undefined && b !== undefined && a !== b) links.push([a, b])
  }
  const iters = opts.iterations ?? (n > 1500 ? 15 : n > 600 ? 35 : 80)
  const k = R / Math.max(1, Math.cbrt(n))
  const disp = new Float64Array(n * 3)
  for (let it = 0; it < iters; it++) {
    disp.fill(0)
    const temp = (R / 10) * (1 - it / iters)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i * 3] - pos[j * 3]
        const dy = pos[i * 3 + 1] - pos[j * 3 + 1]
        const dz = pos[i * 3 + 2] - pos[j * 3 + 2]
        const d2 = dx * dx + dy * dy + dz * dz + 0.01
        const f = (k * k) / d2
        disp[i * 3] += dx * f
        disp[i * 3 + 1] += dy * f
        disp[i * 3 + 2] += dz * f
        disp[j * 3] -= dx * f
        disp[j * 3 + 1] -= dy * f
        disp[j * 3 + 2] -= dz * f
      }
    }
    for (const [a, b] of links) {
      const dx = pos[a * 3] - pos[b * 3]
      const dy = pos[a * 3 + 1] - pos[b * 3 + 1]
      const dz = pos[a * 3 + 2] - pos[b * 3 + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.01
      const f = d / k
      disp[a * 3] -= dx * f * 0.5
      disp[a * 3 + 1] -= dy * f * 0.5
      disp[a * 3 + 2] -= dz * f * 0.5
      disp[b * 3] += dx * f * 0.5
      disp[b * 3 + 1] += dy * f * 0.5
      disp[b * 3 + 2] += dz * f * 0.5
    }
    for (let i = 0; i < n; i++) {
      const dx = disp[i * 3]
      const dy = disp[i * 3 + 1]
      const dz = disp[i * 3 + 2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      const s = Math.min(len, temp) / len
      pos[i * 3] += dx * s
      pos[i * 3 + 1] += dy * s
      pos[i * 3 + 2] += dz * s
      // gentle gravity to keep disconnected parts in frame
      pos[i * 3] *= 0.995
      pos[i * 3 + 1] *= 0.995
      pos[i * 3 + 2] *= 0.995
    }
  }
  const out = new Map<string, Vec3>()
  for (let i = 0; i < n; i++) out.set(nodes[i].id, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]])
  return out
}
