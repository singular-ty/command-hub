/**
 * Singular/ty Intel Graph — proprietary native graph model (no Maltego required).
 * Nodes merge by canonical key (type + normalized value), so the same email seen in
 * Tumbleweed, a DB-search result and an OSINT lookup becomes ONE node with every source listed.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const INTEL_NODE_TYPES = [
  "person",
  "organization",
  "username",
  "email",
  "phone",
  "domain",
  "url",
  "ip",
  "location",
  "technology",
  "program",
  "patent",
  "event",
  "signal",
  "document",
  "record",
  "vulnerability",
  "exploit",
  "breach",
  "certificate",
  "fingerprint",
  "note",
] as const
export type IntelNodeType = (typeof INTEL_NODE_TYPES)[number]

export const INTEL_SOURCES = ["tumbleweed", "db-search-json", "db-search-sql", "osint", "transform", "manual"] as const
export type IntelSource = (typeof INTEL_SOURCES)[number]

export const KANBAN_LANES = ["lead", "investigating", "confirmed", "dismissed"] as const
export type KanbanLane = (typeof KANBAN_LANES)[number]

export interface IntelNode {
  /** Stable id = canonical key (type:normalized-value). */
  id: string
  type: IntelNodeType
  label: string
  value: string
  sources: IntelSource[]
  /** Free-form string props from the origin (evidence class, counts, column values…). */
  props: Record<string, string>
  lane: KanbanLane
  createdAt: string
  updatedAt: string
}

export interface IntelEdge {
  /** Stable id = source|label|target. */
  id: string
  source: string
  target: string
  label: string
  origin: IntelSource
  props?: Record<string, string>
}

export interface IntelGraph {
  version: 1
  nodes: IntelNode[]
  edges: IntelEdge[]
  updatedAt: string
}

export function isNodeType(v: unknown): v is IntelNodeType {
  return typeof v === "string" && (INTEL_NODE_TYPES as readonly string[]).includes(v)
}
export function isLane(v: unknown): v is KanbanLane {
  return typeof v === "string" && (KANBAN_LANES as readonly string[]).includes(v)
}

/** Normalize a value for identity: lowercase + trim for case-insensitive kinds. */
export function normalizeValue(type: IntelNodeType, raw: string): string {
  const v = String(raw ?? "").trim()
  switch (type) {
    case "email":
    case "domain":
    case "username":
      return v.toLowerCase().replace(/\.+$/, "")
    case "url":
      return v.replace(/\/+$/, "")
    case "phone":
      return v.replace(/[^\d+]/g, "")
    case "ip":
      return v.toLowerCase()
    case "vulnerability":
      return v.toUpperCase()
    case "certificate":
      return v.toLowerCase().replace(/^sha256:/, "")
    case "fingerprint":
      return v.toLowerCase().replace(/\s+/g, "")
    case "exploit":
      return v.toUpperCase().replace(/^(?:EDB-?ID:?\s*|EDB-)?(\d+)$/, "EDB-$1")
    default:
      return v.toLowerCase().replace(/\s+/g, " ")
  }
}

export function nodeId(type: IntelNodeType, value: string): string {
  return `${type}:${normalizeValue(type, value)}`
}

export function edgeId(source: string, label: string, target: string): string {
  return `${source}|${label}|${target}`
}

/** Map Tumbleweed / Kepler entity types onto intel node types. */
export function mapExternalType(t: string): IntelNodeType {
  const s = (t || "").toLowerCase()
  if (s === "organization" || s === "org") return "organization"
  if (isNodeType(s)) return s
  return "note"
}

/** Classify a free-text selector (email / ip / domain / url / phone / username / person). */
export function classifySelector(raw: string): IntelNodeType {
  const t = (raw || "").trim()
  if (/^https?:\/\//i.test(t)) return "url"
  if (/^CVE-\d{4}-\d{4,}$/i.test(t)) return "vulnerability"
  if (/^EDB-\d+$/i.test(t)) return "exploit"
  if (/^(favicon-)?mmh3:-?\d{1,11}$/i.test(t)) return "fingerprint"
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t)) return "email"
  if (/^(\d{1,3})(\.\d{1,3}){3}$/.test(t) || /^[0-9a-f]*:[0-9a-f:]+$/i.test(t)) return "ip"
  if (/^\+?\d[\d\s\-().]{6,}$/.test(t)) return "phone"
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(t)) return "domain"
  if (/^@?[a-z0-9._-]{2,40}$/i.test(t)) return "username"
  if (/\s/.test(t)) return "person"
  return "note"
}
