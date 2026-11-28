/**
 * Pure case mutations (no I/O): add/update/move/delete cards, connect/disconnect, timeline,
 * questions, and the bridge into the native Intel Graph (3D web) so the same case can be zoomed
 * out into the existing graph surface instead of duplicating a graph engine.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import {
  KIND_COLUMN,
  clampConfidence,
  cleanAttrs,
  cleanSources,
  connectionId,
  entityId,
  isColumn,
  isKind,
  isState,
  personCardViolation,
  type Connection,
  type Entity,
  type EvidenceState,
  type InvestigatorCase,
} from "./model"

export type OpResult = { ok: true; case: InvestigatorCase; id?: string } | { ok: false; status: number; error: string; detail?: string }

const fail = (status: number, error: string, detail?: string): OpResult => ({ ok: false, status, error, detail })
const touch = (c: InvestigatorCase, now: string): InvestigatorCase => ({ ...c, updatedAt: now })

function defaultState(sources: number, s: unknown): EvidenceState {
  if (isState(s)) return s
  return sources ? "SOURCE-BACKED" : "UNVERIFIED"
}

export function upsertEntity(c: InvestigatorCase, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const kind = b.kind
  const label = String(b.label || "").trim().slice(0, 240)
  if (!isKind(kind)) return fail(400, "invalid_kind")
  if (!label) return fail(400, "label_required")
  const value = b.value ? String(b.value).trim().slice(0, 600) : undefined
  const id = entityId(kind, value || label)
  const sources = cleanSources(b.sources, now)
  const existing = c.entities.find((e) => e.id === id)
  const merged: Entity = {
    id,
    kind,
    label,
    value,
    column: isColumn(b.column) ? b.column : existing?.column || KIND_COLUMN[kind],
    state: defaultState(sources.length + (existing?.sources.length || 0), b.state ?? existing?.state),
    confidence: clampConfidence(b.confidence, existing?.confidence ?? (sources.length ? 0.8 : 0.3)),
    summary: b.summary !== undefined ? String(b.summary).slice(0, 2000) : existing?.summary,
    attrs: { ...(existing?.attrs || {}), ...cleanAttrs(b.attrs) },
    sources: [...(existing?.sources || [])],
    observedAt: b.observedAt && !Number.isNaN(Date.parse(String(b.observedAt))) ? new Date(String(b.observedAt)).toISOString() : existing?.observedAt,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  for (const s of sources) if (!merged.sources.some((x) => x.url === s.url)) merged.sources.push(s)
  const v = personCardViolation(merged, c.scope)
  if (v) return fail(422, v.split(":")[0], v)
  const entities = existing ? c.entities.map((e) => (e.id === id ? merged : e)) : [...c.entities, merged]
  return { ok: true, case: touch({ ...c, entities }, now), id }
}

export function patchEntity(c: InvestigatorCase, id: string, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const e = c.entities.find((x) => x.id === id)
  if (!e) return fail(404, "entity_not_found")
  if (b.column !== undefined && !isColumn(b.column)) return fail(400, "invalid_column")
  if (b.state !== undefined && !isState(b.state)) return fail(400, "invalid_state")
  const next: Entity = {
    ...e,
    column: isColumn(b.column) ? b.column : e.column,
    state: isState(b.state) ? b.state : e.state,
    confidence: b.confidence !== undefined ? clampConfidence(b.confidence, e.confidence) : e.confidence,
    summary: b.summary !== undefined ? String(b.summary).slice(0, 2000) : e.summary,
    attrs: b.attrs ? { ...e.attrs, ...cleanAttrs(b.attrs) } : e.attrs,
    sources: b.sources ? [...e.sources, ...cleanSources(b.sources, now).filter((s) => !e.sources.some((x) => x.url === s.url))] : e.sources,
    updatedAt: now,
  }
  const v = personCardViolation(next, c.scope)
  if (v) return fail(422, v.split(":")[0], v)
  return { ok: true, case: touch({ ...c, entities: c.entities.map((x) => (x.id === id ? next : x)) }, now), id }
}

export function removeEntity(c: InvestigatorCase, id: string, now = new Date().toISOString()): OpResult {
  if (!c.entities.some((e) => e.id === id)) return fail(404, "entity_not_found")
  return {
    ok: true,
    case: touch(
      {
        ...c,
        entities: c.entities.filter((e) => e.id !== id),
        connections: c.connections.filter((k) => k.from !== id && k.to !== id),
        timeline: c.timeline.map((t) => (t.entityId === id ? { ...t, entityId: undefined } : t)),
      },
      now,
    ),
  }
}

export function connect(c: InvestigatorCase, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const from = String(b.from || "")
  const to = String(b.to || "")
  const label = String(b.label || "related to").trim().slice(0, 80) || "related to"
  if (!from || !to || from === to) return fail(400, "from_and_to_required")
  if (!c.entities.some((e) => e.id === from) || !c.entities.some((e) => e.id === to)) return fail(404, "entity_not_found")
  const id = connectionId(from, label, to)
  const sources = cleanSources(b.sources, now)
  const k: Connection = {
    id,
    from,
    to,
    label,
    state: defaultState(sources.length, b.state),
    confidence: clampConfidence(b.confidence, sources.length ? 0.8 : 0.4),
    sources,
    createdAt: c.connections.find((x) => x.id === id)?.createdAt || now,
  }
  const connections = c.connections.some((x) => x.id === id) ? c.connections.map((x) => (x.id === id ? k : x)) : [...c.connections, k]
  return { ok: true, case: touch({ ...c, connections }, now), id }
}

export function disconnect(c: InvestigatorCase, id: string, now = new Date().toISOString()): OpResult {
  if (!c.connections.some((k) => k.id === id)) return fail(404, "connection_not_found")
  return { ok: true, case: touch({ ...c, connections: c.connections.filter((k) => k.id !== id) }, now) }
}

export function addTimeline(c: InvestigatorCase, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const title = String(b.title || "").trim().slice(0, 240)
  const at = String(b.at || "")
  if (!title || Number.isNaN(Date.parse(at))) return fail(400, "title_and_valid_at_required")
  const entityRef = b.entityId ? String(b.entityId) : undefined
  if (entityRef && !c.entities.some((e) => e.id === entityRef)) return fail(404, "entity_not_found")
  const src = cleanSources(b.sourceUrl ? [String(b.sourceUrl)] : [], now)[0]
  const id = randomUUID()
  const entry = { id, at: new Date(at).toISOString(), title, detail: b.detail ? String(b.detail).slice(0, 1000) : undefined, entityId: entityRef, sourceUrl: src?.url }
  return { ok: true, case: touch({ ...c, timeline: [...c.timeline, entry] }, now), id }
}

export function addQuestion(c: InvestigatorCase, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const text = String(b.text || "").trim().slice(0, 600)
  if (!text) return fail(400, "text_required")
  const id = randomUUID()
  return { ok: true, case: touch({ ...c, questions: [...c.questions, { id, text, status: "open", createdAt: now }] }, now), id }
}

export function answerQuestion(c: InvestigatorCase, b: Record<string, unknown>, now = new Date().toISOString()): OpResult {
  const id = String(b.id || "")
  if (!c.questions.some((q) => q.id === id)) return fail(404, "question_not_found")
  const answer = b.answer ? String(b.answer).slice(0, 1000) : undefined
  return {
    ok: true,
    case: touch({ ...c, questions: c.questions.map((q) => (q.id === id ? { ...q, status: answer ? "answered" : "open", answer } : q)) }, now),
  }
}
