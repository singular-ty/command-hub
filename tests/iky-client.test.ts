/**
 * iKy integration — server client + normalizer (no network: hooks stand in for fetch).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ikyBaseUrl, ikyDispatch, ikyStatus, ikyTaskResult, stripTracebacks, validateSelector } from "@/lib/offsec/iky/client"
import { normalizeIkyResult } from "@/lib/offsec/iky/normalize"
import { IKY_MODULES } from "@/lib/offsec/iky/catalog"

const TASK = "9a098dae-12bc-43c5-9372-0050b9f19615"

describe("iKy base URL guard", () => {
  it("defaults to loopback and refuses public hosts", () => {
    expect(ikyBaseUrl({})).toEqual({ ok: true, url: "http://127.0.0.1:5000" })
    expect(ikyBaseUrl({ IKY_API_URL: "http://192.168.1.20:5000" }).ok).toBe(true)
    expect(ikyBaseUrl({ IKY_API_URL: "http://10.0.0.5:5000" }).ok).toBe(true)
    expect(ikyBaseUrl({ IKY_API_URL: "https://iky.example.com" }).ok).toBe(false)
    expect(ikyBaseUrl({ IKY_API_URL: "http://8.8.8.8:5000" }).ok).toBe(false)
    expect(ikyBaseUrl({ IKY_API_URL: "file:///etc/passwd" }).ok).toBe(false)
  })
})

describe("iKy status", () => {
  it("reports not running with start steps and no modules when the backend is unreachable", async () => {
    const s = await ikyStatus({ env: {}, fetchJson: async () => { throw new Error("connect ECONNREFUSED 127.0.0.1:5000") } })
    expect(s.running).toBe(false)
    if (!s.running) {
      expect(s.reason).toMatch(/not reachable/)
      expect(s.startSteps.length).toBeGreaterThan(2)
      expect(JSON.stringify(s)).not.toMatch(/"modules"/)
    }
  })
  it("returns only the NAMES of filled key fields, never key values", async () => {
    const s = await ikyStatus({
      env: {},
      fetchJson: async (url) =>
        url.endsWith("/tasklist")
          ? { ok: true, status: 200, body: { modules: ["github", "holehe"] } }
          : { ok: true, status: 200, body: { keys: [{ id: 1, name: "twitch_client_id", key: "SECRET-VALUE-1" }, { id: 2, name: "emailrep_key", key: "" }] } },
    })
    expect(s.running).toBe(true)
    if (s.running) {
      expect(s.modules).toEqual(["github", "holehe"])
      expect(s.keyFieldsSet).toEqual(["twitch_client_id"])
    }
    expect(JSON.stringify(s)).not.toContain("SECRET-VALUE-1")
  })
})

describe("iKy dispatch", () => {
  it("always sends dev_mode:false so iKy never answers from golden files", async () => {
    let sent: Record<string, unknown> = {}
    let calledUrl = ""
    const r = await ikyDispatch("github", "s3v3nlabs", {
      env: {},
      fetchJson: async (url, init) => {
        calledUrl = url
        sent = JSON.parse(init.body || "{}")
        return { ok: true, status: 200, body: { module: "github", task: TASK } }
      },
    })
    expect(r).toEqual({ ok: true, module: "github", task: TASK, selector: "s3v3nlabs" })
    expect(calledUrl).toBe("http://127.0.0.1:5000/github")
    expect(sent.dev_mode).toBe(false)
  })
  it("rejects unknown modules and bad selectors before any network call", async () => {
    let called = 0
    const hooks = { env: {}, fetchJson: async () => { called += 1; return { ok: true, status: 200, body: {} } } }
    expect((await ikyDispatch("apikey", "x", hooks)).ok).toBe(false)
    expect((await ikyDispatch("../state", "x", hooks)).ok).toBe(false)
    expect((await ikyDispatch("github", "a b; rm -rf /", hooks)).ok).toBe(false)
    expect(called).toBe(0)
  })
  it("returns 503 + start steps (not a result) when iKy is down", async () => {
    const r = await ikyDispatch("github", "s3v3nlabs", { env: {}, fetchJson: async () => { throw new Error("ECONNREFUSED") } })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.status).toBe(503)
      expect(r.startSteps?.length).toBeGreaterThan(0)
    }
  })
  it("validates selectors", () => {
    expect(validateSelector("testuser12345")).toEqual({ ok: true, kind: "username" })
    expect(validateSelector("testuser12345@example.com")).toEqual({ ok: true, kind: "email" })
    expect(validateSelector("").ok).toBe(false)
  })
})

describe("iKy result hygiene", () => {
  it("strips Python tracebacks (server paths) from results", async () => {
    const raw = [{ module: "mastodon" }, { raw: [{ status: "Warning", reason: "not found", traceback: "File \"/workspace/tools/iky/backend/x.py\"" }] }]
    expect(JSON.stringify(stripTracebacks(raw))).not.toContain("/workspace/tools")
    const r = await ikyTaskResult(TASK, { env: {}, fetchJson: async () => ({ ok: true, status: 200, body: { result: raw } }) })
    expect(JSON.stringify(r)).not.toContain("traceback")
    const v = normalizeIkyResult(r.result)
    expect(v.messages).toEqual([{ status: "Warning", reason: "not found" }])
    expect(v.hasData).toBe(false)
  })
  it("rejects malformed task ids", async () => {
    const r = await ikyTaskResult("../../apikey", { env: {}, fetchJson: async () => ({ ok: true, status: 200, body: {} }) })
    expect(r.status).toBe(400)
  })
})

describe("iKy normalizer (recorded real output)", () => {
  const doc = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests/fixtures/iky/github-s3v3nlabs.RECORDED.json"), "utf8"))
  it("maps graph nodes, calendar, repos table, profile and timeline from iKy's shape", () => {
    const v = normalizeIkyResult(doc.result)
    expect(v.module).toBe("github")
    expect(v.param).toBe("s3v3nlabs")
    const gh = v.groups.find((g) => g.key === "github")
    expect(gh?.nodes[0].title).toBe("Github")
    expect(gh?.nodes.some((n) => n.id === "GitRepos" && n.subtitle === "3")).toBe(true)
    expect(v.calendars[0].cells).toHaveLength(6)
    expect(v.tables.find((t) => t.key === "repos")?.rows.map((r) => r.name)).toContain("command-hub")
    expect(v.profile.social[0]).toMatchObject({ name: "Github", username: "s3v3nlabs" })
    expect(v.timeline[0].action).toMatch(/Create Account/)
    expect(v.hasData).toBe(true)
  })
  it("never invents values for empty input", () => {
    const v = normalizeIkyResult(null)
    expect(v).toMatchObject({ module: null, groups: [], tables: [], timeline: [], hasData: false })
  })
})

describe("iKy catalog", () => {
  it("covers every module in iKy's MODULE_REGISTRY (upstream f223ad5)", () => {
    const upstream = ["fullcontact", "peopledatalabs", "github", "keybase", "twitter", "linkedin", "leaks", "gitlab", "usersearch", "emailrep", "socialscan", "instagram", "tiktok", "sherlock", "holehe", "tinder", "venmo", "skype", "search", "reddit", "spotify", "leaklookup", "twitch", "mastodon", "darkweb", "hudsonrock", "youtube"]
    const ids = IKY_MODULES.map((m) => m.id)
    for (const u of upstream) expect(ids).toContain(u)
  })
})
