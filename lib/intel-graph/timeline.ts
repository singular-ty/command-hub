/**
 * Metadata timeline across the intel graph: every dated fact already in the graph — certificate validity,
 * passive-DNS first/last seen, breach dates, account creation, photo capture, RDAP registration/expiry,
 * document dates — as one sorted event list. Reads only real props written by transforms/imports.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { IntelGraph, IntelNode } from "./model"

export const TIMELINE_KINDS = ["certificate", "dns", "breach", "account", "capture", "registration", "document", "signal"] as const
export type TimelineKind = (typeof TIMELINE_KINDS)[number]
export interface TimelineEvent {
  ts: string
  kind: TimelineKind
  title: string
  nodeId: string
  nodeLabel: string
  detail?: string
  edgeId?: string
}

export function toIso(v: string | undefined): string | null {
  const s = (v || "").trim()
  // Bare short numbers ("0", "2024") are not timestamps — V8 would happily read "0" as the year 2000.
  if (!s || /^\d{1,8}$/.test(s)) return null
  let d: Date
  if (/^\d{9,13}$/.test(s)) d = new Date(Number(s) < 1e12 ? Number(s) * 1000 : Number(s))
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(`${s}T00:00:00Z`)
  else if (/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) d = new Date(s.replace(/^(\d{4}):(\d{2}):(\d{2}) /, "$1-$2-$3T") + "Z")
  else d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) || !/\d{2}:\d{2}/.test(s) ? s : s.replace(" ", "T") + "Z")
  const y = d.getUTCFullYear()
  return Number.isNaN(d.getTime()) || y < 1970 || y > 2100 ? null : d.toISOString()
}

type Rule = { key: string; kind: TimelineKind; title: (n: IntelNode) => string; when?: (n: IntelNode) => boolean }
const platform = (n: IntelNode) => n.props.platform || n.props.source_site || n.type
const RULES: Rule[] = [
  { key: "not_before", kind: "certificate", title: () => "certificate valid from", when: (n) => n.type === "certificate" },
  { key: "not_after", kind: "certificate", title: () => "certificate expires", when: (n) => n.type === "certificate" },
  { key: "breach_date", kind: "breach", title: () => "breach occurred" },
  { key: "added", kind: "breach", title: (n) => `breach published (${n.props.source || "catalog"})`, when: (n) => n.type === "breach" },
  { key: "created", kind: "account", title: (n) => `account created (${platform(n)})`, when: (n) => n.type === "url" || n.type === "username" },
  { key: "joined", kind: "account", title: (n) => `account joined (${platform(n)})`, when: (n) => n.type === "url" || n.type === "username" },
  { key: "captured", kind: "capture", title: () => "media captured (EXIF)" },
  { key: "taken", kind: "capture", title: (n) => `photo taken (${n.props.source_site || "public media"})` },
  { key: "rdap_registered", kind: "registration", title: (n) => `${n.type === "ip" ? "network" : "domain"} registered (RDAP)` },
  { key: "rdap_last_changed", kind: "registration", title: () => "registration last changed (RDAP)" },
  { key: "rdap_expires", kind: "registration", title: () => "registration expires (RDAP)" },
  { key: "date", kind: "document", title: (n) => `document dated (${n.props.source || "index"})`, when: (n) => n.type === "document" },
  { key: "last_seen", kind: "signal", title: () => "Wi-Fi last seen (WiGLE)", when: (n) => n.type === "signal" },
]

export function buildTimeline(graph: IntelGraph, opts: { kinds?: TimelineKind[]; focus?: string; from?: string; to?: string; limit?: number } = {}): { events: TimelineEvent[]; total: number; counts: Record<string, number> } {
  const kinds = new Set(opts.kinds?.length ? opts.kinds : TIMELINE_KINDS)
  let scope: Set<string> | null = null
  if (opts.focus) {
    scope = new Set([opts.focus])
    for (const e of graph.edges) {
      if (e.source === opts.focus) scope.add(e.target)
      if (e.target === opts.focus) scope.add(e.source)
    }
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const out: TimelineEvent[] = []
  for (const n of graph.nodes) {
    if (scope && !scope.has(n.id)) continue
    for (const r of RULES) {
      if (!kinds.has(r.kind) || (r.when && !r.when(n))) continue
      const ts = toIso(n.props[r.key])
      if (ts) out.push({ ts, kind: r.kind, title: r.title(n), nodeId: n.id, nodeLabel: n.label, ...(n.props.source ? { detail: n.props.source } : {}) })
    }
  }
  if (kinds.has("dns")) {
    for (const e of graph.edges) {
      if (!e.props || (!e.props.first_seen && !e.props.last_seen)) continue
      if (scope && !scope.has(e.source) && !scope.has(e.target)) continue
      const s = byId.get(e.source)
      const t = byId.get(e.target)
      if (!s || !t) continue
      const pair = `${s.label} ⇄ ${t.label}`
      const rr = (e.props.rrtype || "").toUpperCase()
      const f = toIso(e.props.first_seen)
      const l = toIso(e.props.last_seen)
      if (f) out.push({ ts: f, kind: "dns", title: `first seen ${rr} ${pair}`.replace(/\s+/g, " "), nodeId: e.source, nodeLabel: s.label, detail: e.props.source, edgeId: e.id })
      if (l) out.push({ ts: l, kind: "dns", title: `last seen ${rr} ${pair}`.replace(/\s+/g, " "), nodeId: e.source, nodeLabel: s.label, detail: e.props.source, edgeId: e.id })
    }
  }
  const from = opts.from ? toIso(opts.from) : null
  const to = opts.to ? toIso(opts.to) : null
  const filtered = out.filter((e) => (!from || e.ts >= from) && (!to || e.ts <= to)).sort((a, b) => a.ts.localeCompare(b.ts) || a.title.localeCompare(b.title))
  const counts: Record<string, number> = {}
  for (const e of filtered) counts[e.kind] = (counts[e.kind] || 0) + 1
  const limit = Math.max(1, Math.min(opts.limit ?? 2000, 10_000))
  return { events: filtered.slice(-limit), total: filtered.length, counts }
}
