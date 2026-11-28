/**
 * Investigator board: scope gate (org / public-figure / person staged ladder + audit chain), pure case ops,
 * person-card private-life guard, exports, Intel Graph bridge, and the /api/investigator route (auth fail closed).
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { NextRequest } from "next/server"

type Ladder = typeof import("@/lib/offsec/scope-ladder")
type Gate = typeof import("@/lib/investigator/gate")
type Model = typeof import("@/lib/investigator/model")
type Ops = typeof import("@/lib/investigator/ops")
type Bridge = typeof import("@/lib/investigator/intel-bridge")
type Route = typeof import("@/app/api/investigator/route")
type Store = typeof import("@/lib/investigator/store")
type IGStore = typeof import("@/lib/intel-graph/store")
let L: Ladder, G: Gate, M: Model, O: Ops, B: Bridge, R: Route, S: Store, IG: IGStore

const cwd0 = process.cwd()
const TOKEN = "investigator-test-token-5e1a"
const saved: Record<string, string | undefined> = {}
let tmp = ""

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "investigator-"))
  process.chdir(tmp)
  L = await import("@/lib/offsec/scope-ladder")
  G = await import("@/lib/investigator/gate")
  M = await import("@/lib/investigator/model")
  O = await import("@/lib/investigator/ops")
  B = await import("@/lib/investigator/intel-bridge")
  R = await import("@/app/api/investigator/route")
  S = await import("@/lib/investigator/store")
  IG = await import("@/lib/intel-graph/store")
})
afterAll(() => {
  process.chdir(cwd0)
  fs.rmSync(tmp, { recursive: true, force: true })
})
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "HUB_OPEN_LAB", "SECURE_MODE", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "INVESTIGATOR_PERSON_CASES"]) saved[k] = process.env[k]
  process.env.HUB_API_TOKEN = TOKEN
  delete process.env.HUB_OPEN_LAB
  delete process.env.SECURE_MODE
  delete process.env.INVESTIGATOR_PERSON_CASES
  S.setInvestigatorDirForTests(fs.mkdtempSync(path.join(tmp, "cases-")))
  IG.setIntelGraphDirForTests(fs.mkdtempSync(path.join(tmp, "ig-")))
})
afterEach(() => {
  S.setInvestigatorDirForTests(null)
  IG.setIntelGraphDirForTests(null)
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

const ORG_SCOPE = () => ({ subjectKind: "organization" as const, publicSourceNote: "SEC EDGAR + Wikidata", operator: "t", attestedAt: new Date().toISOString() })
const SRC = [{ url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0000000001", title: "EDGAR" }]

describe("scope gate (staged ladder)", () => {
  it("allows an organization with a public-source note and audits it", () => {
    const r = G.gateCase({ subjectKind: "organization", subject: "Example Corp", publicSourceNote: "SEC EDGAR filings + company site", operator: "tester" })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.scope.auditHash).toMatch(/^[0-9a-f]{64}$/)
    const last = L.readAudit(1)[0]
    expect(last.capability).toBe("investigator:create-case")
    expect(last.allowed).toBe(true)
  })
  it("denies org without note, public figure without role, bad kind", () => {
    expect(G.gateCase({ subjectKind: "organization", subject: "X" })).toMatchObject({ ok: false, error: "public_source_note_required" })
    expect(G.gateCase({ subjectKind: "public-figure", subject: "Y", publicSourceNote: "official bio + filings" })).toMatchObject({ ok: false, error: "public_role_required" })
    expect(G.gateCase({ subjectKind: "spy", subject: "Z" })).toMatchObject({ ok: false, status: 400 })
    expect(L.readAudit(1)[0].allowed).toBe(false)
  })
  it("locks person cases at stage 1, then requires basis + consent + note (+ ref for written consent)", () => {
    const base = { subjectKind: "person", subject: "Me Myself", operator: "tester" }
    expect(G.gateCase(base)).toMatchObject({ ok: false, status: 423, stage: 1 })
    process.env.INVESTIGATOR_PERSON_CASES = "1"
    expect(G.gateCase(base)).toMatchObject({ ok: false, error: "basis_required" })
    expect(G.gateCase({ ...base, basis: "self-audit" })).toMatchObject({ ok: false, error: "consent_attestation_required" })
    expect(G.gateCase({ ...base, basis: "self-audit", consentAttested: true, consentNote: "short" })).toMatchObject({ ok: false, error: "consent_note_required" })
    const note = "Operator auditing their own public exposure."
    expect(G.gateCase({ ...base, basis: "written-consent", consentAttested: true, consentNote: note })).toMatchObject({ ok: false, error: "consent_ref_required" })
    const ok = G.gateCase({ ...base, basis: "self-audit", consentAttested: true, consentNote: note })
    expect(ok.ok).toBe(true)
    // audit chain stays intact
    const entries = L.readAudit(50).reverse()
    for (let i = 1; i < entries.length; i++) expect(entries[i].prevHash).toBe(entries[i - 1].hash)
  })
})

describe("case ops (pure)", () => {
  const mk = () => M.emptyCase({ id: "case-0001-test", title: "T", subject: "Example Corp", scope: ORG_SCOPE() })
  it("upserts entities idempotently, merges sources, defaults column/state", () => {
    let r = O.upsertEntity(mk(), { kind: "domain", label: "example.com", value: "example.com", sources: SRC })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.case.entities[0]).toMatchObject({ id: "domain:example.com", column: "infrastructure", state: "SOURCE-BACKED", confidence: 0.8 })
    r = O.upsertEntity(r.case, { kind: "domain", label: "example.com", value: "example.com", sources: ["https://rdap.org/domain/example.com", "javascript:alert(1)"], state: "OBSERVED" })
    if (!r.ok) throw new Error()
    expect(r.case.entities).toHaveLength(1)
    expect(r.case.entities[0].sources.map((s) => s.url)).toEqual([SRC[0].url, "https://rdap.org/domain/example.com"])
    expect(r.case.entities[0].state).toBe("OBSERVED")
    expect(O.upsertEntity(r.case, { kind: "bogus", label: "x" })).toMatchObject({ ok: false, error: "invalid_kind" })
  })
  it("guards person cards: public role + source required, private-life attrs and phone-like values refused", () => {
    const c = mk()
    expect(O.upsertEntity(c, { kind: "person", label: "Jane Exec", sources: SRC })).toMatchObject({ ok: false, error: "person_card_requires_public_role" })
    expect(O.upsertEntity(c, { kind: "person", label: "Jane Exec", attrs: { role: "CFO" } })).toMatchObject({ ok: false, error: "person_card_requires_source" })
    expect(O.upsertEntity(c, { kind: "person", label: "Jane Exec", attrs: { role: "CFO", home_address: "1 Main" }, sources: SRC })).toMatchObject({ ok: false, error: "person_card_private_attr_refused" })
    expect(O.upsertEntity(c, { kind: "person", label: "Jane Exec", attrs: { role: "CFO", note: "call 212 555 0100 x" }, sources: SRC })).toMatchObject({ ok: false, error: "person_card_phone_like_value_refused" })
    const ok = O.upsertEntity(c, { kind: "person", label: "Jane Exec", attrs: { role: "Chief Financial Officer" }, sources: SRC })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    // patch cannot sneak a private attr in either
    expect(O.patchEntity(ok.case, "person:jane-exec", { attrs: { spouse: "x" } })).toMatchObject({ ok: false, status: 422 })
  })
  it("connects, computes neighborhood, timeline/questions, removes with cascade", () => {
    let c = mk()
    for (const e of [
      { kind: "organization", label: "Example Corp", column: "subject", sources: SRC },
      { kind: "domain", label: "example.com", sources: SRC },
      { kind: "filing", label: "10-K 2025", sources: SRC },
    ]) {
      const r = O.upsertEntity(c, e)
      if (!r.ok) throw new Error(r.error)
      c = r.case
    }
    const k = O.connect(c, { from: "organization:example-corp", to: "domain:example.com", label: "operates", sources: SRC })
    if (!k.ok) throw new Error()
    c = k.case
    expect(O.connect(c, { from: "organization:example-corp", to: "nope" })).toMatchObject({ ok: false, status: 404 })
    const k2 = O.connect(c, { from: "organization:example-corp", to: "filing:10-k-2025", label: "filed" })
    if (!k2.ok) throw new Error()
    c = k2.case
    const nb = M.neighborhood(c, "domain:example.com")
    expect([...nb.nodes].sort()).toEqual(["domain:example.com", "organization:example-corp"])
    const t = O.addTimeline(c, { at: "2019-09-13T13:30:00Z", title: "IPO", entityId: "organization:example-corp", sourceUrl: SRC[0].url })
    if (!t.ok) throw new Error()
    c = t.case
    expect(O.addTimeline(c, { at: "not a date", title: "x" })).toMatchObject({ ok: false })
    const q = O.addQuestion(c, { text: "Who is the registrar of record?" })
    if (!q.ok) throw new Error()
    c = q.case
    const a = O.answerQuestion(c, { id: q.id, answer: "See RDAP" })
    if (!a.ok) throw new Error()
    c = a.case
    expect(c.questions[0].status).toBe("answered")
    const md = M.caseToMarkdown(c, "2026-11-27T23:00:00Z")
    expect(md).toContain("# CASE FILE — T")
    expect(md).toContain("2019-09-13 ET")
    expect(md).toContain("—**operates**→")
    expect(md).toContain("2026-11-27 18:00 ET")
    const { graph, idMap } = B.caseToIntelGraph(c)
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(2)
    expect(idMap.get("domain:example.com")).toBe("domain:example.com")
    const rm = O.removeEntity(c, "organization:example-corp")
    if (!rm.ok) throw new Error()
    expect(rm.case.connections).toHaveLength(0)
    expect(rm.case.timeline[0].entityId).toBeUndefined()
  })
  it("formats ET and clamps confidence", () => {
    expect(M.formatET("2026-07-04T16:00:00Z")).toBe("2026-07-04 12:00 ET")
    expect(M.clampConfidence(7)).toBe(1)
    expect(M.clampConfidence("x", 0.3)).toBe(0.3)
  })
})

function req(url: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`
  return new NextRequest(new URL(url, "http://localhost:3000"), { method: init.method || "GET", headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined })
}
const post = (body: unknown, token?: string | null) => R.POST(req("/api/investigator", { method: "POST", body, token }))

describe("/api/investigator", () => {
  it("fails closed without a valid token and in open lab", async () => {
    expect((await R.GET(req("/api/investigator", { token: null }))).status).toBe(401)
    expect((await post({ action: "create-case" }, "bad")).status).toBe(401)
    delete process.env.HUB_API_TOKEN
    process.env.HUB_OPEN_LAB = "1"
    expect((await R.GET(req("/api/investigator", { token: null }))).status).toBe(403)
  })
  it("gates case creation and runs a full case lifecycle with exports", async () => {
    expect((await R.GET(req("/api/investigator")).then((r) => r.json())).cases).toEqual([])
    const locked = await post({ action: "create-case", subjectKind: "person", subject: "Private Person" })
    expect(locked.status).toBe(423)
    const noNote = await post({ action: "create-case", subjectKind: "organization", subject: "Example Corp" })
    expect(noNote.status).toBe(412)
    const created = await (await post({ action: "create-case", subjectKind: "organization", subject: "Example Corp", publicSourceNote: "EDGAR + Wikidata + company site", operator: "tester" })).json()
    expect(created.ok).toBe(true)
    const caseId = created.id as string
    const e1 = await (await post({ action: "add-entity", caseId, kind: "organization", label: "Example Corp", column: "subject", sources: SRC, state: "DOCUMENTED", confidence: 0.95 })).json()
    expect(e1.ok).toBe(true)
    await post({ action: "add-entity", caseId, kind: "domain", label: "example.com", sources: SRC, state: "OBSERVED" })
    const bad = await post({ action: "add-entity", caseId, kind: "person", label: "Jane", attrs: { role: "CFO", family: "x" }, sources: SRC })
    expect(bad.status).toBe(422)
    const link = await (await post({ action: "connect", caseId, from: "organization:example-corp", to: "domain:example.com", label: "operates" })).json()
    expect(link.stats.connections).toBe(1)
    const mv = await (await post({ action: "update-entity", caseId, id: "domain:example.com", column: "verified" })).json()
    expect(mv.case.entities.find((e: { id: string }) => e.id === "domain:example.com").column).toBe("verified")
    expect((await post({ action: "update-entity", caseId, id: "domain:example.com", column: "nowhere" })).status).toBe(400)
    await post({ action: "add-timeline", caseId, at: "2009-07-17T12:00:00Z", title: "Founded" })
    await post({ action: "add-question", caseId, text: "Subsidiary list current?" })
    const md = await R.GET(req(`/api/investigator?id=${caseId}&format=md`))
    expect(md.headers.get("content-type")).toContain("text/markdown")
    expect(await md.text()).toContain("Example Corp")
    const js = await (await R.GET(req(`/api/investigator?id=${caseId}&format=json`))).json()
    expect(js.entities).toHaveLength(2)
    const push = await (await post({ action: "push-intel-graph", caseId })).json()
    expect(push.ok).toBe(true)
    expect(IG.loadIntelGraph().nodes.some((n) => n.id === "domain:example.com")).toBe(true)
    expect((await post({ action: "delete-case", caseId })).status).toBe(400)
    expect((await post({ action: "delete-case", caseId, confirm: caseId })).status).toBe(200)
    expect((await R.GET(req(`/api/investigator?id=${caseId}`))).status).toBe(404)
    expect((await post({ action: "nope", caseId })).status).toBe(404)
  })
})
