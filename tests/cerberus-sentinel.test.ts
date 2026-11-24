/**
 * Cerberus Sentinel hub store + API — real on-disk chain verification, empty state, auth, hack-back refusal.
 * Zero fake/mock demo data: fixtures are written by this test (or by the Python selftest).
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const env = { ...process.env }
let root: string

function sha256(b: Buffer | string) {
  return crypto.createHash("sha256").update(b).digest("hex")
}
function append(file: string, kind: string, fields: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()) : []
  const prev = lines.length ? (JSON.parse(lines[lines.length - 1]).hash as string) : "genesis"
  const body = { seq: lines.length + 1, ts: new Date().toISOString(), kind, ...fields }
  const keys = Object.keys(body).sort()
  const text = `{${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify((body as Record<string, unknown>)[k])}`).join(",")}}`
  fs.appendFileSync(file, JSON.stringify({ v: 1, prevHash: prev, hash: sha256(prev + text), body: text }) + "\n")
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cerb-hub-"))
  process.env.CERBERUS_DATA_DIR = root
  process.env.HUB_API_TOKEN = "hub-test-token-cerberus"
  delete process.env.OFFSEC_EVIDENCE_KEY
  vi.resetModules()
})
afterEach(() => {
  process.env = { ...env }
  fs.rmSync(root, { recursive: true, force: true })
})

const req = (token?: string, init: RequestInit = {}) =>
  new Request("http://hub.local/api/offsec/cerberus", {
    ...init,
    headers: {
      ...(init.headers || {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "content-type": "application/json",
    },
  })

describe("cerberus store (CJL1 + referral)", () => {
  it("starts empty and verifies a clean chain it appends", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    expect(s.listRuns()).toEqual([])
    const feed0 = s.readFeed()
    expect(feed0.verify.ok).toBe(true)
    expect(feed0.total).toBe(0)
    const r = s.pushFeed({ severity: "info", message: "operator note: lab ready" })
    expect(r.ok).toBe(true)
    expect(s.readFeed().total).toBe(1)
    expect(s.verifyChain(s.feedFile()).ok).toBe(true)
  })

  it("detects a single-byte tamper in the feed", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    s.pushFeed({ severity: "medium", message: "probe" })
    const buf = Buffer.from(fs.readFileSync(s.feedFile()))
    buf[Math.floor(buf.length / 2)] ^= 0x01
    fs.writeFileSync(s.feedFile(), buf)
    expect(s.verifyChain(s.feedFile()).ok).toBe(false)
  })

  it("summarizes a real on-disk run and verifies its referral", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    const runId = "CSR-TEST-unit1"
    const dir = path.join(s.runsDir(), runId)
    fs.mkdirSync(path.join(dir, "referral", "attachments"), { recursive: true })
    append(path.join(dir, "containment-ledger.jsonl"), "start", { version: "t", hack_back: "disabled" })
    append(path.join(dir, "containment-ledger.jsonl"), "action", { op: "block_source", target: "127.0.0.9", action_id: "ACT-1", signer: "HEIMDALL" })
    append(path.join(dir, "alerts.jsonl"), "alert", { alert_id: "CA-1", rule: "DPI-003", severity: "high", src_ip: "127.0.0.9" })
    append(path.join(dir, "heimdall-feed.jsonl"), "heimdall_alert", { severity: "high", message: "DPI-003", rule: "DPI-003" })
    fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify({
      run_id: runId, created_utc: "2026-11-23T00:00:00.000Z", enforcement: { mode: "kernel-nft" },
      alerts: 1, alert_rules: ["DPI-003"], actions_executed: 1, frames_captured: 42,
      all_checks_pass: true, checks: { mirror_isolation: true },
    }))
    // Minimal sealed referral packet (attachments listed match what's on disk)
    const att = path.join(dir, "referral", "attachments")
    for (const name of ["containment-ledger.jsonl", "alerts.jsonl", "heimdall-feed.jsonl"]) {
      fs.copyFileSync(path.join(dir, name), path.join(att, name))
    }
    const attachments = ["containment-ledger.jsonl", "alerts.jsonl", "heimdall-feed.jsonl"].map((n) => ({
      path: `attachments/${n}`,
      sha256: s.sha256File(path.join(att, n)),
      bytes: fs.statSync(path.join(att, n)).size,
      description: n,
    }))
    const packet = {
      format: "cerberus-referral/1",
      packet_id: "REF-unit",
      entity: { organization_name: "<ORGANIZATION_NAME>" },
      attachments,
      integrity: {},
      fre_checklist: [],
      attack_matrix: [],
      containment_timeline: [],
      dpi: { severity_counts: {}, iocs_defanged: {}, findings: [] },
      stream_alerts: [],
      legal: { no_hack_back: "yes", not_legal_advice: true },
    }
    const raw = Buffer.from(JSON.stringify(packet, null, 2) + "\n")
    fs.writeFileSync(path.join(dir, "referral", "referral_packet.json"), raw)
    fs.writeFileSync(path.join(dir, "referral", "REFERRAL_BRIEF.md"), "# brief\n")
    fs.writeFileSync(
      path.join(dir, "referral", "SEAL"),
      JSON.stringify({ packet_sha256: sha256(raw), brief_sha256: s.sha256File(path.join(dir, "referral", "REFERRAL_BRIEF.md")), hmac_sha256: null }),
    )

    const runs = s.listRuns()
    expect(runs).toHaveLength(1)
    expect(runs[0].ledger.ok).toBe(true)
    expect(runs[0].referral?.ok).toBe(true)
    expect(runs[0].enforcement).toBe("kernel-nft")

    const d = s.runDetail(runId)!
    expect(d.timeline.map((t) => t.kind)).toEqual(["start", "action"])
    expect(d.alerts[0].rule).toBe("DPI-003")

    const exp = s.exportReferral(runId)
    expect(exp.ok).toBe(true)

    // Single-byte tamper on the packet must fail verification
    const p = path.join(dir, "referral", "referral_packet.json")
    const b = Buffer.from(fs.readFileSync(p))
    b[Math.floor(b.length / 2)] ^= 0x01
    fs.writeFileSync(p, b)
    expect(s.verifyReferral(path.join(dir, "referral")).ok).toBe(false)
    expect(s.exportReferral(runId).ok).toBe(false)

    // Path traversal refused
    expect(s.safeRunDir("../etc")).toBeNull()
    expect(s.safeRunDir("CSR-TEST-unit1/../x")).toBeNull()
  })

  it("ingests a verified run feed once (dedupe)", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    const runId = "CSR-TEST-ingest"
    const dir = path.join(s.runsDir(), runId)
    fs.mkdirSync(dir, { recursive: true })
    append(path.join(dir, "heimdall-feed.jsonl"), "heimdall_alert", { severity: "high", message: "DPI-003 from 127.0.0.9", rule: "DPI-003" })
    append(path.join(dir, "heimdall-feed.jsonl"), "heimdall_containment", { severity: "info", message: "block_source 127.0.0.9", op: "block_source" })
    const r1 = s.ingestRun(runId)
    expect(r1.ok).toBe(true)
    if (r1.ok) expect(r1.added).toBe(2)
    const r2 = s.ingestRun(runId)
    expect(r2.ok).toBe(true)
    if (r2.ok) expect(r2.added).toBe(0)
    expect(s.readFeed().total).toBe(2)
  })

  it("rejects bad feed severity and empty message", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    expect(s.pushFeed({ severity: "urgent", message: "x" }).ok).toBe(false)
    expect(s.pushFeed({ severity: "info", message: "" }).ok).toBe(false)
  })
})

describe("cerberus API route", () => {
  it("401 without hub token (fail closed)", async () => {
    const { GET, POST } = await import("@/app/api/offsec/cerberus/route")
    expect((await GET(req() as never)).status).toBe(401)
    expect((await POST(req(undefined, { method: "POST", body: "{}" }) as never)).status).toBe(401)
  })

  it("status empty when no runs exist", async () => {
    const { GET } = await import("@/app/api/offsec/cerberus/route")
    const j = await (await GET(req("hub-test-token-cerberus") as never)).json()
    expect(j.ok).toBe(true)
    expect(j.runs).toEqual([])
    expect(j.latest).toBeNull()
    expect(j.hackBack).toMatch(/1030/)
    expect(j.feed.total).toBe(0)
  })

  it("refuses hack-back actions with 403", async () => {
    const { POST } = await import("@/app/api/offsec/cerberus/route")
    for (const action of ["hack_back", "counter_attack", "strike", "scan_source"]) {
      const r = await POST(req("hub-test-token-cerberus", { method: "POST", body: JSON.stringify({ action, target: "203.0.113.9" }) }) as never)
      expect(r.status).toBe(403)
      const j = await r.json()
      expect(j.error).toBe("hack_back_refused")
      expect(j.reason).toMatch(/1030/)
    }
  })

  it("push_feed + verify_run end to end", async () => {
    const s = await import("@/lib/offsec/cerberus/store")
    const { POST, GET } = await import("@/app/api/offsec/cerberus/route")
    const push = await POST(
      req("hub-test-token-cerberus", { method: "POST", body: JSON.stringify({ action: "push_feed", severity: "low", message: "note from operator" }) }) as never,
    )
    expect(push.status).toBe(200)
    expect((await push.json()).ok).toBe(true)
    const feed = await (await GET(new Request("http://hub.local/api/offsec/cerberus?view=feed", { headers: { authorization: "Bearer hub-test-token-cerberus" } }) as never)).json()
    expect(feed.total).toBe(1)
    expect(feed.verify.ok).toBe(true)

    const runId = "CSR-API"
    const dir = path.join(s.runsDir(), runId)
    fs.mkdirSync(dir, { recursive: true })
    append(path.join(dir, "containment-ledger.jsonl"), "start", { version: "t" })
    fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ run_id: runId, alerts: 0, actions_executed: 0, all_checks_pass: true, enforcement: { mode: "userspace" } }))
    const v = await POST(req("hub-test-token-cerberus", { method: "POST", body: JSON.stringify({ action: "verify_run", runId }) }) as never)
    const vj = await v.json()
    expect(vj.ok).toBe(true)
    expect(vj.summary.ledger.ok).toBe(true)
  })
})
