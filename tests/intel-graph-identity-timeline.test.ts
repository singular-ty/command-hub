/**
 * Breach → identity correlation (per-anchor attribution, corroboration, legacy single-anchor fallback) and the
 * metadata timeline across graph dates; plus the /api/intel-graph "identities" + "timeline" actions.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { NextRequest } from "next/server"
import { emptyGraph, mergeInto } from "@/lib/intel-graph/merge"
import { mergeTransformOutput } from "@/lib/intel-graph/service"
import { parseDeHashed } from "@/lib/intel-graph/connectors/leaks"
import { correlateIdentities, commitIdentities } from "@/lib/intel-graph/identity"
import { buildTimeline, toIso } from "@/lib/intel-graph/timeline"
import { nodeId, type IntelGraph } from "@/lib/intel-graph/model"
import { setIntelGraphDirForTests, saveIntelGraph, loadIntelGraph } from "@/lib/intel-graph/store"
import * as graphRoute from "@/app/api/intel-graph/route"

function breachGraph(): IntelGraph {
  let g = mergeInto(emptyGraph(), [
    { type: "email", value: "alice@x.com", source: "manual" },
    { type: "email", value: "bob@y.com", source: "manual" },
  ]).graph
  const alice = parseDeHashed({ entries: [
    { database_name: "LinkedIn", email: ["alice@x.com"], username: ["alice99"], password: ["hunter2"] },
    { database_name: "Adobe", email: ["alice@x.com"], username: ["alice99"], phone: ["+1 555 0100"] },
  ] }, "alice@x.com", 50)
  g = mergeTransformOutput(g, { id: nodeId("email", "alice@x.com"), type: "email", value: "alice@x.com" }, "sd.DeHashedSearch", alice).graph
  const bob = parseDeHashed({ entries: [{ database_name: "LinkedIn", email: ["bob@y.com"], username: ["bobby"] }] }, "bob@y.com", 50)
  g = mergeTransformOutput(g, { id: nodeId("email", "bob@y.com"), type: "email", value: "bob@y.com" }, "sd.DeHashedSearch", bob).graph
  return g
}

describe("breach → identity", () => {
  it("attributes co-occurrence per queried selector: a shared breach never merges unrelated people", () => {
    const g = breachGraph()
    expect(JSON.stringify(g)).not.toContain("hunter2")
    const r = correlateIdentities(g)
    expect(r.clusters).toHaveLength(2)
    const alice = r.clusters.find((c) => c.members.some((m) => m.value === "alice@x.com"))!
    const bob = r.clusters.find((c) => c.members.some((m) => m.value === "bob@y.com"))!
    expect(alice.members.map((m) => m.value).sort()).toEqual(["+15550100", "alice99", "alice@x.com"].sort())
    expect(bob.members.map((m) => m.value).sort()).toEqual(["bob@y.com", "bobby"])
    expect(alice.confidence).toBe("corroborated")
    expect(alice.links.find((l) => [l.a, l.b].includes(nodeId("username", "alice99")))).toMatchObject({ strength: "corroborated", breaches: expect.arrayContaining(["LinkedIn", "Adobe"]) })
    expect(alice.links.find((l) => [l.a, l.b].includes(nodeId("phone", "+1 555 0100")))?.strength).toBe("single-breach")
    expect(bob.confidence).toBe("single-breach")
    expect(r.clusters[0].confidence).toBe("corroborated")
    // ≥2 shared breaches keeps only the corroborated pair
    const strict = correlateIdentities(g, { minBreaches: 2 })
    expect(strict.clusters.map((c) => c.members.map((m) => m.value).sort())).toEqual([["alice99", "alice@x.com"]])
  })
  it("legacy unattributed edges: used when the breach has one anchor, skipped (counted) when ambiguous", () => {
    const E = (s: string, t: string, label: string) => ({ source: s, target: t, label, origin: "transform" as const })
    const g = mergeInto(emptyGraph(), [
      { type: "email", value: "a@a.com", source: "manual" }, { type: "email", value: "b@b.com", source: "manual" },
      { type: "breach", value: "solo", source: "transform" }, { type: "breach", value: "shared", source: "transform" },
      { type: "username", value: "u1", source: "transform" }, { type: "username", value: "u2", source: "transform" },
    ], [
      E("email:a@a.com", "breach:solo", "exposed in (DeHashed)"), E("breach:solo", "username:u1", "co-occurs in solo"),
      E("email:a@a.com", "breach:shared", "exposed in (DeHashed)"), E("email:b@b.com", "breach:shared", "exposed in (DeHashed)"), E("breach:shared", "username:u2", "co-occurs in shared"),
    ]).graph
    const r = correlateIdentities(g)
    expect(r.clusters.map((c) => c.members.map((m) => m.value).sort())).toEqual([["a@a.com", "u1"]])
    expect(r.stats.ambiguousEdges).toBe(1)
  })
  it("commit writes identity-candidate notes linked to members (idempotent)", () => {
    const g = breachGraph()
    const r = correlateIdentities(g)
    const m = commitIdentities(g, r.clusters)
    expect(m.addedNodes).toBe(2)
    const note = m.graph.nodes.find((n) => n.type === "note" && n.label.includes("alice"))!
    expect(note.props).toMatchObject({ confidence: "corroborated", members: "3" })
    expect(m.graph.edges.filter((e) => e.source === note.id)).toHaveLength(3)
    expect(commitIdentities(m.graph, r.clusters).addedNodes).toBe(0)
  })
})

describe("timeline", () => {
  function datedGraph(): IntelGraph {
    let g = mergeInto(emptyGraph(), [
      { type: "domain", value: "example.com", source: "manual", props: { rdap_registered: "1995-08-14T04:00:00Z", rdap_expires: "2027-08-13T04:00:00Z" } },
      { type: "certificate", value: "serial:0c1f", source: "transform", props: { not_before: "2026-01-15T00:00:00Z", not_after: "2027-01-15T23:59:59Z" } },
      { type: "breach", value: "Adobe", source: "transform", props: { breach_date: "2013-10-04", added: "2013-12-04T00:00:00Z", source: "Have I Been Pwned" } },
      { type: "url", value: "https://github.com/octocat", source: "osint", props: { platform: "github", created: "2011-01-25T18:44:36Z" } },
      { type: "document", value: "media:abc", source: "osint", props: { captured: "2008-10-23T14:27:07Z" } },
      { type: "document", value: "intelx:1", source: "transform", props: { date: "not a date", source: "Intelligence X" } },
      { type: "ip", value: "93.184.215.14", source: "transform" },
    ]).graph
    g = mergeInto(g, [], [
      { source: "domain:example.com", target: "certificate:serial:0c1f", label: "certificate (crt.sh)", origin: "transform" },
      { source: "domain:example.com", target: "ip:93.184.215.14", label: "A history (pDNS mnemonic)", origin: "transform", props: { rrtype: "a", first_seen: "2017-09-01T00:00:00Z", last_seen: "2026-11-01T00:00:00Z", source: "mnemonic" } },
    ]).graph
    return g
  }
  it("orders every dated fact across sources; skips unparseable dates", () => {
    const t = buildTimeline(datedGraph())
    expect(t.events.map((e) => `${e.ts.slice(0, 10)} ${e.kind}`)).toEqual([
      "1995-08-14 registration", "2008-10-23 capture", "2011-01-25 account", "2013-10-04 breach", "2013-12-04 breach",
      "2017-09-01 dns", "2026-01-15 certificate", "2026-11-01 dns", "2027-01-15 certificate", "2027-08-13 registration",
    ])
    expect(t.counts).toMatchObject({ registration: 2, dns: 2, certificate: 2, breach: 2, account: 1, capture: 1 })
    expect(t.events.find((e) => e.kind === "dns")?.title).toMatch(/^first seen A example\.com ⇄ 93\.184\.215\.14/)
    expect(t.events.find((e) => e.kind === "account")?.title).toBe("account created (github)")
  })
  it("filters by kind, focus node (+ neighbours) and date range", () => {
    const g = datedGraph()
    expect(buildTimeline(g, { kinds: ["breach"] }).total).toBe(2)
    const f = buildTimeline(g, { focus: "domain:example.com" })
    expect(new Set(f.events.map((e) => e.kind))).toEqual(new Set(["registration", "certificate", "dns"]))
    expect(buildTimeline(g, { from: "2026-01-01", to: "2026-12-31" }).events.map((e) => e.kind)).toEqual(["certificate", "dns"])
  })
  it("parses the date formats transforms emit", () => {
    expect(toIso("2008:10:23 14:27:07")).toBe("2008-10-23T14:27:07.000Z")
    expect(toIso("1700000000")).toBe("2023-11-14T22:13:20.000Z")
    expect(toIso("2021-05-05 10:00:00")).toBe("2021-05-05T10:00:00.000Z")
    expect(toIso("0")).toBeNull()
    expect(toIso("1960-01-01")).toBeNull()
  })
})

describe("/api/intel-graph identities + timeline actions", () => {
  const TOKEN = "outlier-route-token-77"
  let dir = ""
  const prev = process.env.HUB_API_TOKEN
  beforeEach(() => {
    process.env.HUB_API_TOKEN = TOKEN
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "outlier-route-"))
    setIntelGraphDirForTests(dir)
  })
  afterEach(() => {
    setIntelGraphDirForTests(null)
    fs.rmSync(dir, { recursive: true, force: true })
    prev === undefined ? delete process.env.HUB_API_TOKEN : (process.env.HUB_API_TOKEN = prev)
  })
  const req = (body: unknown, token: string | null = TOKEN) =>
    new NextRequest(new URL("/api/intel-graph", "http://localhost:3000"), { method: "POST", headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  it("fails closed, correlates, commits, and returns the timeline", async () => {
    expect((await graphRoute.POST(req({ action: "timeline" }, null))).status).toBe(401)
    saveIntelGraph(breachGraph())
    const id = await (await graphRoute.POST(req({ action: "identities" }))).json()
    expect(id.clusters).toHaveLength(2)
    expect(loadIntelGraph().nodes.some((n) => n.type === "note")).toBe(false)
    const c = await (await graphRoute.POST(req({ action: "identities", commit: true }))).json()
    expect(c.committed.addedNodes).toBe(2)
    const tl = await (await graphRoute.POST(req({ action: "timeline", kinds: ["breach", "bogus"] }))).json()
    expect(tl.ok).toBe(true)
    expect(tl.kinds).toContain("certificate")
    expect(tl.total).toBe(0) // DeHashed groups carry no dates — nothing invented
  })
})
