/**
 * Investigator board — ops-style case file model (client-safe, pure).
 * A case is a Kanban of evidence-graded entity cards + labelled connections + a dated timeline
 * + open questions. Every card carries an evidence state, a 0–1 confidence and its source links.
 * Nothing is seeded: cases start empty and the operator adds what real sources show.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */

export const BOARD_COLUMNS = ["subject", "organizations", "people", "infrastructure", "documents", "events", "leads", "verified"] as const
export type BoardColumn = (typeof BOARD_COLUMNS)[number]

export const COLUMN_LABEL: Record<BoardColumn, string> = {
  subject: "Subject",
  organizations: "Organizations",
  people: "People (public roles)",
  infrastructure: "Domains & Infrastructure",
  documents: "Documents & Filings",
  events: "Events",
  leads: "Leads",
  verified: "Verified",
}

export const ENTITY_KINDS = [
  "organization",
  "person",
  "domain",
  "ip",
  "nameserver",
  "mailserver",
  "repository",
  "account",
  "filing",
  "document",
  "event",
  "identifier",
  "location",
  "product",
  "note",
] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

/** Default column for a newly added card of each kind (the operator can move it). */
export const KIND_COLUMN: Record<EntityKind, BoardColumn> = {
  organization: "organizations",
  person: "people",
  domain: "infrastructure",
  ip: "infrastructure",
  nameserver: "infrastructure",
  mailserver: "infrastructure",
  repository: "infrastructure",
  account: "infrastructure",
  filing: "documents",
  document: "documents",
  event: "events",
  identifier: "documents",
  location: "organizations",
  product: "organizations",
  note: "leads",
}

/** Evidence ladder, strongest first. */
export const EVIDENCE_STATES = ["DOCUMENTED", "SOURCE-BACKED", "OBSERVED", "INFERRED", "UNVERIFIED"] as const
export type EvidenceState = (typeof EVIDENCE_STATES)[number]
export const EVIDENCE_HINT: Record<EvidenceState, string> = {
  DOCUMENTED: "Stated in an official/primary record (filing, registry, statute).",
  "SOURCE-BACKED": "Stated by a cited secondary source (Wikidata, press, org site).",
  OBSERVED: "Directly observed by the operator via a live query (DNS, RDAP, API).",
  INFERRED: "Analyst inference from other cards; not stated anywhere.",
  UNVERIFIED: "Claim or lead with no supporting source yet.",
}

export const SUBJECT_KINDS = ["organization", "public-figure", "person"] as const
export type SubjectKind = (typeof SUBJECT_KINDS)[number]

export const PERSON_BASES = ["self-audit", "written-consent"] as const
export type PersonBasis = (typeof PERSON_BASES)[number]

export interface SourceRef {
  url: string
  title?: string
  /** ISO timestamp when the operator retrieved it. */
  retrievedAt?: string
}

export interface Entity {
  id: string
  kind: EntityKind
  label: string
  value?: string
  column: BoardColumn
  state: EvidenceState
  confidence: number
  summary?: string
  attrs: Record<string, string>
  sources: SourceRef[]
  /** When the fact applies / was observed (ISO), distinct from card creation. */
  observedAt?: string
  createdAt: string
  updatedAt: string
}

export interface Connection {
  id: string
  from: string
  to: string
  label: string
  state: EvidenceState
  confidence: number
  sources: SourceRef[]
  createdAt: string
}

export interface TimelineEntry {
  id: string
  at: string
  title: string
  detail?: string
  entityId?: string
  sourceUrl?: string
}

export interface OpenQuestion {
  id: string
  text: string
  status: "open" | "answered"
  answer?: string
  createdAt: string
}

export interface ScopeRecord {
  subjectKind: SubjectKind
  /** organization / public-figure: why public sources suffice. */
  publicSourceNote?: string
  /** public-figure: the public role being examined. */
  publicRole?: string
  /** person: lawful basis + consent attestation. */
  basis?: PersonBasis
  consentAttested?: boolean
  consentNote?: string
  consentRef?: string
  operator: string
  attestedAt: string
  /** sha256 hash of the scope-audit chain entry written for this attestation. */
  auditHash?: string
}

export interface InvestigatorCase {
  version: 1
  id: string
  title: string
  subject: string
  summary: string
  scope: ScopeRecord
  entities: Entity[]
  connections: Connection[]
  timeline: TimelineEntry[]
  questions: OpenQuestion[]
  createdAt: string
  updatedAt: string
}

export function isColumn(v: unknown): v is BoardColumn {
  return typeof v === "string" && (BOARD_COLUMNS as readonly string[]).includes(v)
}
export function isKind(v: unknown): v is EntityKind {
  return typeof v === "string" && (ENTITY_KINDS as readonly string[]).includes(v)
}
export function isState(v: unknown): v is EvidenceState {
  return typeof v === "string" && (EVIDENCE_STATES as readonly string[]).includes(v)
}
export function isSubjectKind(v: unknown): v is SubjectKind {
  return typeof v === "string" && (SUBJECT_KINDS as readonly string[]).includes(v)
}

export function clampConfidence(v: unknown, fallback = 0.5): number {
  const n = typeof v === "number" ? v : Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9.@:/_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96)
}

/** Stable entity id: kind + normalized value (or label). Same fact added twice ⇒ same card. */
export function entityId(kind: EntityKind, valueOrLabel: string): string {
  return `${kind}:${slug(valueOrLabel)}`
}
export function connectionId(from: string, label: string, to: string): string {
  return `${from}|${slug(label)}|${to}`
}

const SAFE_URL = /^https?:\/\/[^\s<>"']+$/i
export function cleanSources(raw: unknown, now: string): SourceRef[] {
  if (!Array.isArray(raw)) return []
  const out: SourceRef[] = []
  for (const r of raw.slice(0, 40)) {
    const o = (typeof r === "string" ? { url: r } : r) as Record<string, unknown>
    const url = String(o?.url || "").trim()
    if (!SAFE_URL.test(url) || url.length > 2000) continue
    out.push({
      url,
      title: o.title ? String(o.title).slice(0, 240) : undefined,
      retrievedAt: o.retrievedAt && !Number.isNaN(Date.parse(String(o.retrievedAt))) ? new Date(String(o.retrievedAt)).toISOString() : now,
    })
  }
  return out
}

export function cleanAttrs(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== "object") return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    if (v === undefined || v === null || v === "") continue
    out[k.slice(0, 48)] = String(v).slice(0, 600)
  }
  return out
}

/**
 * Private-life guard for PERSON cards on cases that are not consented self-audits.
 * People are allowed only in their public role: a `role` attribute and at least one source are
 * required, and private-life attributes (home address, personal phone, family, DOB, IDs) are refused.
 */
const PRIVATE_KEY = /(home|address|residen|phone|mobile|cell|family|spouse|wife|husband|partner|child|kid|parent|relative|dob|birth|ssn|social.?security|passport|license|plate|personal.?email)/i
const PHONE_VALUE = /(?:\+?\d[\s().-]?){10,}/
export function personCardViolation(e: Pick<Entity, "kind" | "label" | "value" | "attrs" | "sources" | "summary">, scope: ScopeRecord): string | null {
  if (e.kind !== "person") return null
  if (scope.subjectKind === "person" && scope.consentAttested) return null
  if (!e.attrs.role) return "person_card_requires_public_role: add attrs.role (e.g. 'Chief Financial Officer')"
  if (!e.sources.length) return "person_card_requires_source: cite where the public role is stated"
  for (const [k, v] of Object.entries(e.attrs)) {
    if (PRIVATE_KEY.test(k)) return `person_card_private_attr_refused: ${k}`
    if (PHONE_VALUE.test(v)) return `person_card_phone_like_value_refused: ${k}`
  }
  if (PHONE_VALUE.test(`${e.label} ${e.value || ""} ${e.summary || ""}`)) return "person_card_phone_like_value_refused"
  return null
}

export function emptyCase(input: { id: string; title: string; subject: string; summary?: string; scope: ScopeRecord }, now = new Date().toISOString()): InvestigatorCase {
  return {
    version: 1,
    id: input.id,
    title: input.title.slice(0, 200),
    subject: input.subject.slice(0, 200),
    summary: (input.summary || "").slice(0, 4000),
    scope: input.scope,
    entities: [],
    connections: [],
    timeline: [],
    questions: [],
    createdAt: now,
    updatedAt: now,
  }
}

/** Neighborhood of a card: itself + every card one connection away, and those connections. */
export function neighborhood(c: Pick<InvestigatorCase, "connections">, id: string): { nodes: Set<string>; edges: Set<string> } {
  const nodes = new Set<string>([id])
  const edges = new Set<string>()
  for (const k of c.connections) {
    if (k.from === id || k.to === id) {
      edges.add(k.id)
      nodes.add(k.from)
      nodes.add(k.to)
    }
  }
  return { nodes, edges }
}

export function caseStats(c: InvestigatorCase) {
  const byColumn: Record<string, number> = {}
  const byState: Record<string, number> = {}
  for (const e of c.entities) {
    byColumn[e.column] = (byColumn[e.column] || 0) + 1
    byState[e.state] = (byState[e.state] || 0) + 1
  }
  const sources = new Set<string>()
  for (const e of c.entities) for (const s of e.sources) sources.add(s.url)
  const meanConfidence = c.entities.length ? Math.round((c.entities.reduce((a, e) => a + e.confidence, 0) / c.entities.length) * 100) / 100 : 0
  return {
    entities: c.entities.length,
    connections: c.connections.length,
    timeline: c.timeline.length,
    openQuestions: c.questions.filter((q) => q.status === "open").length,
    uniqueSources: sources.size,
    meanConfidence,
    byColumn,
    byState,
  }
}

/** Format an ISO timestamp in America/New_York with an explicit ET label. */
export function formatET(iso: string | undefined, withTime = true): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).formatToParts(d)
  const p = (t: string) => parts.find((x) => x.type === t)?.value || ""
  const date = `${p("year")}-${p("month")}-${p("day")}`
  return withTime ? `${date} ${p("hour") === "24" ? "00" : p("hour")}:${p("minute")} ET` : `${date} ET`
}

function mdEscape(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")
}

/** Ops-dossier Markdown export of a case. */
export function caseToMarkdown(c: InvestigatorCase, generatedAt = new Date().toISOString()): string {
  const st = caseStats(c)
  const byId = new Map(c.entities.map((e) => [e.id, e]))
  const L: string[] = []
  L.push(`# CASE FILE — ${c.title}`)
  L.push("")
  L.push(`- **Subject:** ${c.subject} (${c.scope.subjectKind})`)
  L.push(`- **Case ID:** \`${c.id}\``)
  L.push(`- **Opened:** ${formatET(c.createdAt)} · **Updated:** ${formatET(c.updatedAt)} · **Exported:** ${formatET(generatedAt)}`)
  L.push(`- **Scope:** ${c.scope.subjectKind === "person" ? `${c.scope.basis} — consent attested: ${c.scope.consentAttested ? "yes" : "no"}` : `public sources — ${c.scope.publicSourceNote || ""}`}${c.scope.publicRole ? ` · public role: ${c.scope.publicRole}` : ""}`)
  L.push(`- **Attested by:** ${c.scope.operator} at ${formatET(c.scope.attestedAt)}${c.scope.auditHash ? ` · audit \`${c.scope.auditHash.slice(0, 16)}…\`` : ""}`)
  L.push(`- **Counts:** ${st.entities} entities · ${st.connections} connections · ${st.timeline} timeline entries · ${st.uniqueSources} unique sources · mean confidence ${st.meanConfidence}`)
  L.push("")
  L.push("## Summary")
  L.push("")
  L.push(c.summary || "_No summary yet._")
  L.push("")
  L.push("## Entities")
  L.push("")
  L.push("| Column | Kind | Entity | State | Conf. | Sources |")
  L.push("|---|---|---|---|---|---|")
  for (const col of BOARD_COLUMNS) {
    for (const e of c.entities.filter((x) => x.column === col)) {
      const src = e.sources.map((s, i) => `[${i + 1}](${s.url})`).join(" ")
      L.push(`| ${COLUMN_LABEL[col]} | ${e.kind} | ${mdEscape(e.label)}${e.attrs.role ? ` — ${mdEscape(e.attrs.role)}` : ""} | ${e.state} | ${e.confidence.toFixed(2)} | ${src || "—"} |`)
    }
  }
  L.push("")
  L.push("## Connections")
  L.push("")
  for (const k of c.connections) {
    L.push(`- ${mdEscape(byId.get(k.from)?.label || k.from)} —**${mdEscape(k.label)}**→ ${mdEscape(byId.get(k.to)?.label || k.to)} (${k.state}, ${k.confidence.toFixed(2)})`)
  }
  if (!c.connections.length) L.push("_None._")
  L.push("")
  L.push("## Timeline (ET)")
  L.push("")
  for (const t of [...c.timeline].sort((a, b) => a.at.localeCompare(b.at))) {
    L.push(`- **${formatET(t.at, false)}** — ${mdEscape(t.title)}${t.detail ? `: ${mdEscape(t.detail)}` : ""}${t.sourceUrl ? ` ([source](${t.sourceUrl}))` : ""}`)
  }
  if (!c.timeline.length) L.push("_None._")
  L.push("")
  L.push("## Open questions")
  L.push("")
  for (const q of c.questions) L.push(`- [${q.status === "answered" ? "x" : " "}] ${mdEscape(q.text)}${q.answer ? ` — ${mdEscape(q.answer)}` : ""}`)
  if (!c.questions.length) L.push("_None._")
  L.push("")
  L.push("## Evidence list")
  L.push("")
  const seen = new Map<string, SourceRef>()
  for (const e of c.entities) for (const s of e.sources) if (!seen.has(s.url)) seen.set(s.url, s)
  let i = 1
  for (const s of seen.values()) L.push(`${i++}. ${s.title ? `${mdEscape(s.title)} — ` : ""}<${s.url}> (retrieved ${formatET(s.retrievedAt)})`)
  if (!seen.size) L.push("_None._")
  L.push("")
  L.push("---")
  L.push("Evidence states: " + EVIDENCE_STATES.map((s) => `**${s}** = ${EVIDENCE_HINT[s]}`).join(" "))
  L.push("")
  return L.join("\n")
}
