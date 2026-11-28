"use client"

/**
 * Visual vocabulary for the investigator board: entity-kind icons + colours and evidence-state badges.
 * Ghostlight palette (matches components/intel-graph/graph-3d TYPE_COLORS where kinds overlap).
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import {
  AtSign,
  Building2,
  CalendarClock,
  File,
  FileText,
  Fingerprint,
  GitBranch,
  Globe,
  Mail,
  MapPin,
  Network,
  Package,
  Server,
  StickyNote,
  User,
  type LucideIcon,
} from "lucide-react"
import type { EntityKind, EvidenceState } from "@/lib/investigator/model"

export const KIND_ICON: Record<EntityKind, LucideIcon> = {
  organization: Building2,
  person: User,
  domain: Globe,
  ip: Server,
  nameserver: Network,
  mailserver: Mail,
  repository: GitBranch,
  account: AtSign,
  filing: FileText,
  document: File,
  event: CalendarClock,
  identifier: Fingerprint,
  location: MapPin,
  product: Package,
  note: StickyNote,
}

export const KIND_RGB: Record<EntityKind, [number, number, number]> = {
  organization: [120, 200, 255],
  person: [255, 120, 160],
  domain: [90, 240, 200],
  ip: [120, 255, 120],
  nameserver: [90, 220, 170],
  mailserver: [255, 200, 90],
  repository: [190, 140, 255],
  account: [190, 140, 255],
  filing: [200, 170, 120],
  document: [200, 170, 120],
  event: [255, 180, 220],
  identifier: [170, 170, 200],
  location: [255, 240, 120],
  product: [160, 220, 255],
  note: [150, 150, 150],
}
export const rgb = (c: [number, number, number], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

export const STATE_RGB: Record<EvidenceState, [number, number, number]> = {
  DOCUMENTED: [80, 230, 140],
  "SOURCE-BACKED": [90, 210, 255],
  OBSERVED: [150, 160, 255],
  INFERRED: [255, 190, 80],
  UNVERIFIED: [255, 95, 95],
}

export function StateBadge({ state, compact = false }: { state: EvidenceState; compact?: boolean }) {
  const c = STATE_RGB[state]
  return (
    <span
      className="inline-flex items-center gap-1 rounded-sm border px-1 font-mono text-[9px] leading-[14px] tracking-wider"
      style={{ borderColor: rgb(c, 0.55), color: rgb(c), background: rgb(c, 0.08) }}
      title={state}
      data-testid="evidence-state"
    >
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: rgb(c) }} />
      {compact ? state.split("-")[0].slice(0, 3) : state}
    </span>
  )
}

export function ConfidenceBar({ value, width = 48 }: { value: number; width?: number }) {
  const hue = Math.round(value * 120)
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[9px] text-[color:var(--ghost-dim)]" title={`confidence ${value.toFixed(2)}`}>
      <span className="relative inline-block h-1 overflow-hidden rounded-full bg-white/10" style={{ width }}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${value * 100}%`, background: `hsl(${hue} 80% 55%)` }} />
      </span>
      {value.toFixed(2)}
    </span>
  )
}

export function KindIcon({ kind, size = 12 }: { kind: EntityKind; size?: number }) {
  const I = KIND_ICON[kind]
  return <I size={size} style={{ color: rgb(KIND_RGB[kind]) }} aria-label={kind} />
}
