/**
 * Lawful-recon gate: stage 1 flag → lawful-use ack + basis → typed subject in an active, in-window scope (exact, geofenced)
 * → attestation; every allow/deny is in the hash-chained audit. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

type Ladder = typeof import("@/lib/offsec/scope-ladder")
type Gate = typeof import("@/lib/person-recon/gate")
let L: Ladder
let G: Gate
let scopeId = ""
const cwd0 = process.cwd()
const saved = process.env.PERSON_RECON_ENABLED

beforeAll(async () => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "person-gate-")))
  L = await import("@/lib/offsec/scope-ladder")
  G = await import("@/lib/person-recon/gate")
})
afterAll(() => process.chdir(cwd0))
beforeEach(() => {
  process.env.PERSON_RECON_ENABLED = "1"
  const r = L.createScope({
    name: "recon-test",
    authorizationRef: "ROE-7",
    authorizedTargets: ["username:octocat", "email:jane@example.com", "geo:51.5007/-0.1246/300", "media:*", "example.com"],
    operatorIdentity: "tester",
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  })
  if (!r.ok) throw new Error(r.error)
  scopeId = r.scope.id
  L.setScopeActive(scopeId, true)
})
afterEach(() => (saved === undefined ? delete process.env.PERSON_RECON_ENABLED : (process.env.PERSON_RECON_ENABLED = saved)))

const ok = () => ({ scopeId, acknowledged: true, lawfulBasis: "authorized-engagement", attestation: `authorized under scope ${scopeId}`, operator: "tester" })

describe("matchSubject", () => {
  it("matches typed entries exactly — no prefix/suffix looseness for people", () => {
    const s = L.getScope(scopeId)!
    expect(G.matchSubject(s, "username:OctoCat")).toBe("username:octocat")
    expect(G.matchSubject(s, "username:octo")).toBeNull()
    expect(G.matchSubject(s, "username:octocat2")).toBeNull()
    expect(G.matchSubject(s, "username:example.com")).toBeNull()
    expect(G.matchSubject(s, "email:jane@example.com")).toBe("email:jane@example.com")
    expect(G.matchSubject(s, "email:john@example.com")).toBeNull()
    expect(G.matchSubject(s, "media:" + "a".repeat(64))).toBe("media:*")
  })
  it("geofences by haversine distance", () => {
    const s = L.getScope(scopeId)!
    expect(G.matchSubject(s, "geo:51.5010/-0.1240")).toBe("geo:51.5007/-0.1246/300") // ~55 m
    expect(G.matchSubject(s, "geo:51.5050/-0.1246")).toBeNull() // ~480 m
    expect(G.matchSubject(s, "geo:nan/1")).toBeNull()
  })
})

describe("gateRecon stages", () => {
  it("stage 1 locked by default (423)", () => {
    delete process.env.PERSON_RECON_ENABLED
    expect(G.reconEnabled()).toBe(false)
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok() })).toMatchObject({ ok: false, status: 423, error: "stage1_locked", stage: 1 })
  })
  it("lawful-use acknowledgement and a known basis are required (412)", () => {
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok(), acknowledged: false })).toMatchObject({ ok: false, status: 412, error: "lawful_use_ack_required" })
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok(), lawfulBasis: "curiosity" })).toMatchObject({ ok: false, status: 412, error: "lawful_basis_required" })
  })
  it("scope must exist and list the subject (412/403)", () => {
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok(), scopeId: "nope" })).toMatchObject({ ok: false, status: 412, error: "stage2_no_scope" })
    expect(G.gateRecon({ capability: "username", subject: "username:torvalds", ...ok() })).toMatchObject({ ok: false, status: 403, error: "stage2_subject_not_in_scope" })
  })
  it("inactive scope and missing attestation are blocked by the ladder", () => {
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok(), attestation: "trust me" })).toMatchObject({ ok: false, status: 403, stage: 3 })
    L.setScopeActive(scopeId, false)
    expect(G.gateRecon({ capability: "username", subject: "username:octocat", ...ok() })).toMatchObject({ ok: false, status: 403, stage: 2 })
  })
  it("allows a fully gated request and audits allow + deny with basis and ack", () => {
    const g = G.gateRecon({ capability: "geo", subject: "geo:51.5009/-0.1250", ...ok() })
    expect(g).toMatchObject({ ok: true, matched: "geo:51.5007/-0.1246/300" })
    G.gateRecon({ capability: "username", subject: "username:torvalds", ...ok() })
    const audit = L.readAudit(50)
    const allow = audit.find((a) => a.capability === "person-recon:geo" && a.allowed)
    expect(allow?.attestation).toMatch(/basis=authorized-engagement \| ack=lawful-use/)
    const deny = audit.find((a) => a.capability === "person-recon:username" && !a.allowed && a.target === "username:torvalds")
    expect(deny?.reason).toBe("stage2_subject_not_in_scope")
  })
})
