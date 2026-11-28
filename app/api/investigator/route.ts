/**
 * /api/investigator — Kanban investigator case files (hub-token gated, fail closed).
 * GET                       → case list (summaries + stats)
 * GET ?id=<case>            → full case + stats
 * GET ?id=<case>&format=md|json → dossier export (attachment)
 * POST { action: create-case | set-summary | add-entity | update-entity | delete-entity | connect |
 *        disconnect | add-timeline | add-question | answer-question | push-intel-graph | delete-case }
 * create-case runs the scope gate (lib/investigator/gate) and logs the attestation to the scope audit chain.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { randomUUID } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { caseStats, caseToMarkdown, emptyCase, type InvestigatorCase } from "@/lib/investigator/model"
import { gateCase } from "@/lib/investigator/gate"
import { deleteCase, listCases, loadCase, saveCase } from "@/lib/investigator/store"
import { addQuestion, addTimeline, answerQuestion, connect, disconnect, patchEntity, removeEntity, upsertEntity, type OpResult } from "@/lib/investigator/ops"
import { caseToIntelInputs } from "@/lib/investigator/intel-bridge"
import { crossLink, mergeInto } from "@/lib/intel-graph/merge"
import { loadIntelGraph, saveIntelGraph } from "@/lib/intel-graph/store"

const SURFACE = "investigator"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const id = request.nextUrl.searchParams.get("id")
  if (!id) {
    const cases = listCases().map((c) => ({ id: c.id, title: c.title, subject: c.subject, subjectKind: c.scope.subjectKind, updatedAt: c.updatedAt, stats: caseStats(c) }))
    return NextResponse.json({ ok: true, cases })
  }
  const c = loadCase(id)
  if (!c) return NextResponse.json({ ok: false, error: "case_not_found" }, { status: 404 })
  const format = request.nextUrl.searchParams.get("format")
  const base = c.subject.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 48) || "case"
  if (format === "md") {
    return new NextResponse(caseToMarkdown(c), {
      headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="case-${base}.md"` },
    })
  }
  if (format === "json") {
    return new NextResponse(JSON.stringify(c, null, 2), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="case-${base}.json"` },
    })
  }
  return NextResponse.json({ ok: true, case: c, stats: caseStats(c) })
}

function done(r: OpResult) {
  if (!r.ok) return NextResponse.json(r, { status: r.status })
  saveCase(r.case)
  return NextResponse.json({ ok: true, id: r.id, case: r.case, stats: caseStats(r.case) })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(b.action || "")
  try {
    if (action === "create-case") {
      const gate = gateCase({
        subjectKind: b.subjectKind,
        subject: String(b.subject || ""),
        operator: b.operator ? String(b.operator) : undefined,
        publicSourceNote: b.publicSourceNote ? String(b.publicSourceNote) : undefined,
        publicRole: b.publicRole ? String(b.publicRole) : undefined,
        basis: b.basis ? String(b.basis) : undefined,
        consentAttested: b.consentAttested === true,
        consentNote: b.consentNote ? String(b.consentNote) : undefined,
        consentRef: b.consentRef ? String(b.consentRef) : undefined,
      })
      if (!gate.ok) return NextResponse.json(gate, { status: gate.status })
      const c = emptyCase({ id: randomUUID(), title: String(b.title || b.subject).trim() || String(b.subject), subject: String(b.subject).trim(), summary: b.summary ? String(b.summary) : "", scope: gate.scope })
      saveCase(c)
      return NextResponse.json({ ok: true, id: c.id, case: c, stats: caseStats(c) })
    }

    const c: InvestigatorCase | null = loadCase(String(b.caseId || ""))
    if (!c) return NextResponse.json({ ok: false, error: "case_not_found" }, { status: 404 })
    const now = new Date().toISOString()
    switch (action) {
      case "set-summary":
        return done({ ok: true, case: { ...c, summary: String(b.summary || "").slice(0, 4000), title: b.title ? String(b.title).slice(0, 200) : c.title, updatedAt: now } })
      case "add-entity":
        return done(upsertEntity(c, b, now))
      case "update-entity":
        return done(patchEntity(c, String(b.id || ""), b, now))
      case "delete-entity":
        return done(removeEntity(c, String(b.id || ""), now))
      case "connect":
        return done(connect(c, b, now))
      case "disconnect":
        return done(disconnect(c, String(b.id || ""), now))
      case "add-timeline":
        return done(addTimeline(c, b, now))
      case "add-question":
        return done(addQuestion(c, b, now))
      case "answer-question":
        return done(answerQuestion(c, b, now))
      case "push-intel-graph": {
        const { nodes, edges } = caseToIntelInputs(c)
        const merged = mergeInto(loadIntelGraph(), nodes, edges, now)
        const linked = crossLink(merged.graph)
        saveIntelGraph(linked.graph)
        return NextResponse.json({ ok: true, addedNodes: merged.addedNodes + linked.addedNodes, mergedNodes: merged.mergedNodes, addedEdges: merged.addedEdges + linked.addedEdges })
      }
      case "delete-case": {
        if (b.confirm !== c.id) return NextResponse.json({ ok: false, error: "confirm_required", detail: "send confirm:<caseId>" }, { status: 400 })
        deleteCase(c.id)
        return NextResponse.json({ ok: true })
      }
      default:
        return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: "investigator_error", detail: (e as Error).message.slice(0, 300) }, { status: 500 })
  }
}
