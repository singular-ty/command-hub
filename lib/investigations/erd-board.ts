/**
 * LiamERD board model (pure, client-safe) — the investigation board persists the operator's own entities
 * and links to local-data/erd/board.json. Replaces the hardcoded mock case
 * ("JOHN MITCHELL", invented seizures and dates) the board used to open with.
 * A fresh install starts with an empty board.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */

export const NODE_TYPES = ["person", "place", "item", "data"] as const
export const NODE_STATUS = ["active", "inactive", "target", "investigated"] as const
export const PRIORITIES = ["low", "medium", "high", "critical"] as const
export const LINK_TYPES = ["related", "associated", "located", "owns", "knows", "suspicious"] as const

export interface ErdNode {
  id: string
  type: (typeof NODE_TYPES)[number]
  title: string
  subtitle?: string
  description?: string
  photoUrl?: string
  metadata: Record<string, string | number | boolean>
  position: { x: number; y: number }
  connections: string[]
  status: (typeof NODE_STATUS)[number]
  priority: (typeof PRIORITIES)[number]
}
export interface ErdLink {
  id: string
  from: string
  to: string
  type: (typeof LINK_TYPES)[number]
  strength: number
  metadata?: Record<string, string | number | boolean>
}
export interface ErdBoard {
  nodes: ErdNode[]
  connections: ErdLink[]
  updatedAt?: string
}

const MAX_NODES = 2000
const MAX_LINKS = 10000
const MAX_STR = 4000
const MAX_PHOTO = 2_000_000 // data: URLs from the upload button

function str(v: unknown, max = MAX_STR): string | undefined {
  return typeof v === "string" ? v.slice(0, max) : undefined
}
function oneOf<T extends readonly string[]>(v: unknown, list: T, dflt: T[number]): T[number] {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T[number]) : dflt
}
function num(v: unknown, dflt: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : dflt
}
function meta(v: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  if (!v || typeof v !== "object" || Array.isArray(v)) return out
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 100)) {
    if (typeof val === "string") out[k.slice(0, 200)] = val.slice(0, MAX_STR)
    else if (typeof val === "number" && Number.isFinite(val)) out[k.slice(0, 200)] = val
    else if (typeof val === "boolean") out[k.slice(0, 200)] = val
  }
  return out
}

/** Validate/normalize an untrusted board payload; drops malformed entries and dangling links. */
export function sanitizeBoard(input: unknown): ErdBoard {
  const raw = (input && typeof input === "object" ? input : {}) as { nodes?: unknown; connections?: unknown }
  const nodes: ErdNode[] = []
  const seen = new Set<string>()
  for (const n of Array.isArray(raw.nodes) ? raw.nodes.slice(0, MAX_NODES) : []) {
    if (!n || typeof n !== "object") continue
    const o = n as Record<string, unknown>
    const id = str(o.id, 200)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const pos = (o.position && typeof o.position === "object" ? o.position : {}) as Record<string, unknown>
    const photo = str(o.photoUrl, MAX_PHOTO)
    nodes.push({
      id,
      type: oneOf(o.type, NODE_TYPES, "data"),
      title: str(o.title, 300) || "UNTITLED",
      subtitle: str(o.subtitle, 300),
      description: str(o.description),
      photoUrl: photo && /^(data:image\/|https:\/\/)/.test(photo) ? photo : undefined,
      metadata: meta(o.metadata),
      position: { x: num(pos.x, 0), y: num(pos.y, 0) },
      connections: Array.isArray(o.connections) ? o.connections.filter((c): c is string => typeof c === "string").slice(0, 500) : [],
      status: oneOf(o.status, NODE_STATUS, "inactive"),
      priority: oneOf(o.priority, PRIORITIES, "low"),
    })
  }
  const connections: ErdLink[] = []
  for (const c of Array.isArray(raw.connections) ? raw.connections.slice(0, MAX_LINKS) : []) {
    if (!c || typeof c !== "object") continue
    const o = c as Record<string, unknown>
    const id = str(o.id, 200)
    const from = str(o.from, 200)
    const to = str(o.to, 200)
    if (!id || !from || !to || !seen.has(from) || !seen.has(to)) continue
    connections.push({
      id,
      from,
      to,
      type: oneOf(o.type, LINK_TYPES, "related"),
      strength: Math.max(0, Math.min(1, num(o.strength, 0.5))),
      metadata: o.metadata ? meta(o.metadata) : undefined,
    })
  }
  return { nodes, connections }
}

/** Deterministic placement for a new node: next free cell of a grid, no random positions. */
export function nextGridPosition(count: number, cols = 4, cellW = 220, cellH = 160, origin = { x: 100, y: 100 }) {
  return { x: origin.x + (count % cols) * cellW, y: origin.y + Math.floor(count / cols) * cellH }
}

