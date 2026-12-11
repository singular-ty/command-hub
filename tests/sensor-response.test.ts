/**
 * Sensor-response lane (security batch 2026-11-27, item 5). Real OS actions on Linux:
 * SIGSTOP/SIGCONT/SIGKILL against child processes this test spawns, real copy + chmod
 * quarantine on temp files. Firewall isolation commands are captured (argv + ruleset) via an
 * injected runner — the box firewall is never modified (TEST_MATRIX: nft apply UNTESTED).
 */
import { spawn, type ChildProcess } from "child_process"
import crypto from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest"
import { linuxExecutor, linuxStartTime, nftIsolationRuleset, type Runner } from "@/lib/heimdall/response/executor"
import { respondToSensorEvent, reverseAction, holdIsolation, tickLeases, tierB, takeOrders, loadState, resetFpBudget, laneSnapshot } from "@/lib/heimdall/response/lane"
import { changeAllowlist, matchAllowlist, loadAllowlist } from "@/lib/heimdall/response/allowlist"
import { enableEngagement, engagementState, disableEngagement } from "@/lib/heimdall/response/engagement"
import { computeConfidence, tierAGate } from "@/lib/heimdall/response/scoring"
import { DEFAULT_POLICY, loadPolicy } from "@/lib/heimdall/response/policy"
import { mintCommanderToken } from "@/lib/security/commander-token"
import { verifyAuditLog, readAudit } from "@/lib/security/audit-log"
import { canonical, sha256Hex } from "@/lib/heimdall/response/store"
import type { SensorEvent } from "@/lib/heimdall/sensor/schema"

const HOST = "hub-test-host"
const MIN = 60_000
let dir = ""
let children: ChildProcess[] = []
const env0 = { ...process.env }

const calls: { cmd: string; args: string[]; input?: string }[] = []
const recRunner: Runner = async (cmd, args, input) => {
  calls.push({ cmd, args, input })
  return { code: 0, stdout: "", stderr: "" }
}
const deps = (over: Record<string, unknown> = {}) => ({ executor: linuxExecutor(recRunner), localHost: HOST, ...over })

function ev(over: Partial<SensorEvent> = {}): SensorEvent {
  return {
    schema: "heimdall.sensor.v1", sensor_id: "s1", boot_id: "boot-aaaa-0001", seq: 1, ts: new Date().toISOString(), host: HOST,
    source: "sysmon", sources: ["defender"], severity: "critical", category: "execution", summary: "known-bad payload",
    known_bad: true, deterministic: true, rule_id: "R-KB-001", ...over,
  } as SensorEvent
}

function spawnVictim(): { child: ChildProcess; pid: number; image: string } {
  const image = path.join(dir, "victim-sleep")
  if (!fs.existsSync(image)) fs.copyFileSync(fs.realpathSync("/bin/sleep"), image), fs.chmodSync(image, 0o755)
  const child = spawn(image, ["120"], { stdio: "ignore" })
  children.push(child)
  return { child, pid: child.pid!, image }
}
function procState(pid: number): string {
  const s = fs.readFileSync(`/proc/${pid}/stat`, "utf8")
  return s.slice(s.lastIndexOf(")") + 2).split(" ")[0]
}
async function waitState(pid: number, want: RegExp) {
  for (let i = 0; i < 50 && !want.test(procState(pid)); i++) await new Promise((r) => setTimeout(r, 20))
  return procState(pid)
}
function tmpFile(name: string, mode = 0o755): string {
  const f = path.join(dir, "files", name)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, `#!/bin/sh\necho ${name} ${crypto.randomUUID()}\n`)
  fs.chmodSync(f, mode)
  return f
}
const sha = (f: string) => sha256Hex(fs.readFileSync(f))
const tok = (action: string, target: string, ref: string | null = null, now = Date.now()) => mintCommanderToken({ action, target, ref, mintedBy: "principal:minter" }, now)

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sensor-response-"))
  Object.assign(process.env, {
    HEIMDALL_RESPONSE_DIR: path.join(dir, "response"),
    AUDIT_LOG_DIR: path.join(dir, "audit"),
    AUDIT_LOG_HMAC_KEY: "a".repeat(48),
    COMMANDER_TOKEN_SECRET: "c".repeat(48),
    COMMANDER_NONCE_STORE: path.join(dir, "nonces.jsonl"),
    HEIMDALL_WITNESS_HOST: "10.9.8.7",
  })
  calls.length = 0
})
afterEach(() => {
  for (const c of children) {
    try {
      process.kill(c.pid!, "SIGCONT")
      c.kill("SIGKILL")
    } catch {
      /* gone */
    }
  }
  children = []
  process.env = { ...env0 }
  fs.rmSync(dir, { recursive: true, force: true })
})
afterAll(() => {
  process.env = { ...env0 }
})

describe("Tier A gate (Christian 2026-11-27 thresholds)", () => {
  it("critical needs ≥85, high needs ≥90, plus ≥2 sources | known-bad | tamper, deterministic only", () => {
    const p = DEFAULT_POLICY
    // critical 70 + 2 sources 15 = 85 → pass
    expect(tierAGate(ev({ known_bad: false, sources: ["defender"] }), p).pass).toBe(true)
    // critical 70 + single source + nothing = 70 → fail
    expect(tierAGate(ev({ known_bad: false, sources: [] }), p)).toMatchObject({ pass: false, reason: "below_confidence_threshold" })
    // high 55 + 2 sources 15 + tamper_context 15 = 85 < 90 → fail; +known_bad 30 → pass
    expect(tierAGate(ev({ severity: "high", known_bad: false, attrs: { tamper_context: 15 } }), p)).toMatchObject({ pass: false })
    expect(tierAGate(ev({ severity: "high", known_bad: true }), p).pass).toBe(true)
    // high confidence but no corroboration / known-bad / tamper → fail
    expect(tierAGate(ev({ severity: "critical", known_bad: false, sources: [], attrs: { defender_detection: true } }), p)).toMatchObject({ pass: false, reason: "no_corroboration_known_bad_or_tamper" })
    // medium never
    expect(tierAGate(ev({ severity: "medium" }), p)).toMatchObject({ pass: false, reason: "severity_below_high" })
    // non-deterministic never
    expect(tierAGate(ev({ deterministic: false }), p)).toMatchObject({ pass: false, reason: "not_deterministic_match" })
    expect(tierAGate(ev({ rule_id: undefined }), p)).toMatchObject({ pass: false, reason: "not_deterministic_match" })
    // sensor-supplied confidence is ignored
    expect(computeConfidence(ev({ known_bad: false, sources: [], confidence: 100 }))).toBe(70)
  })
  it("policy overrides can only tighten (thresholds up, budgets down) and isolation timings clamp", () => {
    const f = path.join(dir, "policy.json")
    fs.writeFileSync(f, JSON.stringify({ tierA: { minConfidenceCritical: 10 }, fpBudget: { suspendPer15m: 99 }, isolation: { timeoutMinutes: 1, witnessLostExpireMinutes: 500, onTimeout: "hold" } }))
    process.env.HEIMDALL_RESPONSE_POLICY = f
    const p = loadPolicy()
    expect(p.tierA.minConfidenceCritical).toBe(85)
    expect(p.fpBudget.suspendPer15m).toBe(3)
    expect(p.isolation).toEqual({ timeoutMinutes: 5, onTimeout: "hold", witnessLostExpireMinutes: 60 })
    expect(p.witness.host).toBe("10.9.8.7")
  })
})

describe("Tier A suspend (real SIGSTOP/SIGCONT on a spawned child)", () => {
  it("auto-suspends without approval, reverses in one step, and logs signed", async () => {
    const v = spawnVictim()
    const st = linuxStartTime(v.pid)!
    const d = await respondToSensorEvent(ev({ target: { type: "process", pid: v.pid, start_time: st, image: v.image } }), { seq: 1 }, deps())
    expect(d).toMatchObject({ decision: "applied", reason: "tier_a" })
    expect(await waitState(v.pid, /T/)).toBe("T")
    const r = await reverseAction(d.action_id!, "principal:approver", deps())
    expect(r.ok).toBe(true)
    expect(await waitState(v.pid, /[SR]/)).toMatch(/[SR]/)
    expect(verifyAuditLog("sensor-response").ok).toBe(true)
    expect(readAudit("sensor-response").map((x) => x.event)).toEqual(expect.arrayContaining(["tier_a_action", "tier_a_reversed"]))
  })
  it("refuses a reused pid (start-time mismatch) and records the failure", async () => {
    const v = spawnVictim()
    const d = await respondToSensorEvent(ev({ target: { type: "process", pid: v.pid, start_time: "1", image: v.image } }), { seq: 1 }, deps())
    expect(d.decision).toBe("alert_only")
    expect(d.reason).toContain("pid_reused_start_time_mismatch")
    expect(procState(v.pid)).not.toBe("T")
  })
  it("lease: auto-resume at 4 h (24 h for known-bad)", async () => {
    const now = Date.now()
    const a = spawnVictim()
    const b = spawnVictim()
    const da = await respondToSensorEvent(ev({ known_bad: false, sources: ["defender", "security"], target: { type: "process", pid: a.pid, image: a.image } }), { seq: 1 }, deps({ now }))
    const db = await respondToSensorEvent(ev({ known_bad: true, target: { type: "process", pid: b.pid, image: b.image } }), { seq: 2 }, deps({ now }))
    expect(da.decision).toBe("applied")
    expect(db.decision).toBe("applied")
    // `now` jumps the 4h/24h leases in this turn, but SIGSTOP is real: until the
    // child is scheduled, /proc state stays R (stop pending). A SIGCONT in that
    // window cancels the pending stop. Confirm both are T before ticking.
    expect(await waitState(a.pid, /T/)).toBe("T")
    expect(await waitState(b.pid, /T/)).toBe("T")
    await tickLeases(deps({ now: now + 4 * 3600_000 + 1 }))
    expect(await waitState(a.pid, /[SR]/)).toMatch(/[SR]/)
    expect(procState(b.pid)).toBe("T")
    const mid = loadState().state.actions
    expect(mid.find((x) => x.action_id === da.action_id)!.status).toBe("expired")
    expect(mid.find((x) => x.action_id === db.action_id)!.status).toBe("applied")
    await tickLeases(deps({ now: now + 24 * 3600_000 + 1 }))
    expect(await waitState(b.pid, /[SR]/)).toMatch(/[SR]/)
    expect(loadState().state.actions.find((x) => x.action_id === db.action_id)!.status).toBe("expired")
  })
  it("veto list: protected images / hub pid are alert-only and escalate", async () => {
    const d1 = await respondToSensorEvent(ev({ target: { type: "process", pid: 4242, image: "C:\\Windows\\System32\\lsass.exe" } }), { seq: 1 }, deps())
    expect(d1).toMatchObject({ decision: "alert_only", reason: "vetoed_protected_target" })
    const d2 = await respondToSensorEvent(ev({ target: { type: "process", pid: process.pid } }), { seq: 2 }, deps())
    expect(d2.reason).toBe("vetoed_protected_target")
    const d3 = await respondToSensorEvent(ev({ target: { type: "process", pid: 777, image: "/usr/local/bin/ollama" } }), { seq: 3 }, deps())
    expect(d3.reason).toBe("vetoed_protected_target")
    expect(loadState().state.flags.some((f) => f.flag === "vetoed_target_escalate_tier_b")).toBe(true)
  })
})

describe("Tier A quarantine (copy + deny-execute, original stays)", () => {
  it("copies 0400 to the store, clears exec bits on the original, restore re-enables", async () => {
    const f = tmpFile("payload.sh", 0o755)
    const h = sha(f)
    const d = await respondToSensorEvent(ev({ target: { type: "file", path: f, image_sha256: h } }), { seq: 1 }, deps())
    expect(d.decision).toBe("applied")
    const a = loadState().state.actions.find((x) => x.action_id === d.action_id)!
    expect(fs.existsSync(f)).toBe(true)
    expect(fs.statSync(f).mode & 0o111).toBe(0)
    expect(fs.statSync(a.quarantine!.copy).mode & 0o777).toBe(0o400)
    expect(sha(a.quarantine!.copy)).toBe(h)
    expect((await reverseAction(d.action_id!, "principal:approver", deps())).ok).toBe(true)
    expect(fs.statSync(f).mode & 0o777).toBe(0o755)
    expect(fs.existsSync(a.quarantine!.copy)).toBe(true) // copy retained until owner dismisses
  })
  it("no auto-restore on tick; refuses symlinks and hash mismatches; vetoed paths alert-only", async () => {
    const f = tmpFile("p2.sh")
    const d = await respondToSensorEvent(ev({ target: { type: "file", path: f } }), { seq: 1 }, deps())
    await tickLeases(deps({ now: Date.now() + 48 * 3600_000 }))
    expect(fs.statSync(f).mode & 0o111).toBe(0)
    expect(loadState().state.actions.find((x) => x.action_id === d.action_id)!.status).toBe("applied")
    const link = path.join(dir, "files", "link.sh")
    fs.symlinkSync(tmpFile("p3.sh"), link)
    expect((await respondToSensorEvent(ev({ target: { type: "file", path: link } }), { seq: 2 }, deps())).reason).toContain("symlink_refused")
    expect((await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("p4.sh"), image_sha256: "0".repeat(64) } }), { seq: 3 }, deps())).reason).toContain("artifact_hash_mismatch")
    expect((await respondToSensorEvent(ev({ target: { type: "file", path: "/usr/bin/env" } }), { seq: 4 }, deps())).reason).toBe("vetoed_protected_target")
  })
})

describe("Tier A isolation (witness/management exempt; auto-lift)", () => {
  const iso = () => ev({ requested_action: "isolate_network", tamper: true, category: "tamper", target: { type: "network" } })
  it("ruleset keeps loopback, DHCP, established and the witness only", () => {
    const r = nftIsolationRuleset({ witnessHost: "10.9.8.7", witnessPort: 443, managementHosts: ["10.0.0.5"] })
    expect(r).toContain("policy drop")
    expect(r).toContain('oif "lo" accept')
    expect(r).toContain("udp sport 68 udp dport 67 accept")
    expect(r).toContain("ip daddr 10.9.8.7 tcp dport 443 accept")
    expect(r).toContain("ip daddr 10.0.0.5 accept")
  })
  it("applies via nft, auto-lifts at 15 min without witness contact", async () => {
    const now = Date.now()
    const d = await respondToSensorEvent(iso(), { seq: 1 }, deps({ now }))
    expect(d.decision).toBe("applied")
    expect(calls[0]).toMatchObject({ cmd: "nft", args: ["-f", "-"] })
    expect(calls[0].input).toContain("10.9.8.7")
    await tickLeases(deps({ now: now + 14 * MIN }))
    expect(calls.length).toBe(1)
    await tickLeases(deps({ now: now + 15 * MIN }))
    expect(calls[1]).toMatchObject({ cmd: "nft", args: ["delete", "table", "inet", "heimdall_isolate"] })
    expect(loadState().state.actions.find((a) => a.action_id === d.action_id)!.status).toBe("expired")
  })
  it("with witness contact: auto-lifts at 30 min unconfirmed; a hold (owner confirm) keeps it", async () => {
    const t0 = Date.now()
    const d = await respondToSensorEvent(iso(), { seq: 1 }, deps({ now: t0 }))
    for (const m of [10, 20, 29]) await respondToSensorEvent(ev({ category: "heartbeat", attrs: { witness_ok: true } }), null, deps({ now: t0 + m * MIN }))
    await tickLeases(deps({ now: t0 + 30 * MIN }))
    expect(loadState().state.actions.find((a) => a.action_id === d.action_id)!.status).toBe("expired")
    // second isolation needs a new 60-min budget window
    const t1 = t0 + 61 * MIN
    const d2 = await respondToSensorEvent(iso(), { seq: 2 }, deps({ now: t1 }))
    expect(d2.decision).toBe("applied")
    expect(holdIsolation(d2.action_id!, "principal:approver", t1).ok).toBe(true)
    await respondToSensorEvent(ev({ category: "heartbeat", attrs: { witness_ok: true } }), null, deps({ now: t1 + 25 * MIN }))
    await tickLeases(deps({ now: t1 + 31 * MIN }))
    expect(loadState().state.actions.find((a) => a.action_id === d2.action_id)!.status).toBe("applied")
  })
  it("onTimeout=hold keeps isolation at timeout and flags it", async () => {
    process.env.HEIMDALL_ISOLATION_ON_TIMEOUT = "hold"
    const t0 = Date.now()
    const d = await respondToSensorEvent(iso(), { seq: 1 }, deps({ now: t0 }))
    await respondToSensorEvent(ev({ category: "heartbeat", attrs: { witness_ok: true } }), null, deps({ now: t0 + 25 * MIN }))
    await tickLeases(deps({ now: t0 + 31 * MIN }))
    const s = loadState().state
    expect(s.actions.find((a) => a.action_id === d.action_id)!.status).toBe("applied")
    expect(s.flags.some((f) => f.flag === "isolation_timeout_hold")).toBe(true)
  })
})

describe("FP budget (3 suspend / 5 quarantine per 15m, 1 isolation per 60m, 6 per 15m, 12 per day)", () => {
  it("suspend cap 3 per 15 min → deny, alert-only, flag", async () => {
    const now = Date.now()
    const out = []
    for (let i = 0; i < 4; i++) {
      const v = spawnVictim()
      out.push(await respondToSensorEvent(ev({ target: { type: "process", pid: v.pid, image: v.image } }), { seq: i }, deps({ now })))
    }
    expect(out.map((d) => d.decision)).toEqual(["applied", "applied", "applied", "alert_only"])
    expect(out[3].reason).toBe("fp_budget_exhausted:suspend_15m")
    expect(loadState().state.flags.some((f) => f.flag === "fp_budget_exhausted")).toBe(true)
  })
  it("quarantine cap 5, total 6 per 15 min, 12 per day", async () => {
    const t0 = Date.now()
    const q = async (i: number, now: number) => (await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile(`q${i}.sh`) } }), { seq: i }, deps({ now }))).reason
    const r1 = []
    for (let i = 0; i < 6; i++) r1.push(await q(i, t0))
    expect(r1).toEqual(["tier_a", "tier_a", "tier_a", "tier_a", "tier_a", "fp_budget_exhausted:quarantine_15m"])
    const v = spawnVictim()
    expect((await respondToSensorEvent(ev({ target: { type: "process", pid: v.pid, image: v.image } }), { seq: 50 }, deps({ now: t0 }))).reason).toBe("tier_a") // 6th total
    expect(await q(60, t0 + MIN)).toBe("fp_budget_exhausted:total_15m")
    for (let i = 0; i < 5; i++) expect(await q(100 + i, t0 + 16 * MIN)).toBe("tier_a") // 11 today
    expect(await q(200, t0 + 32 * MIN)).toBe("tier_a") // 12
    expect(await q(201, t0 + 33 * MIN)).toBe("fp_budget_exhausted:day")
    // Commander-gated reset
    expect(resetFpBudget(null, "x", t0 + 34 * MIN).ok).toBe(false)
    expect(resetFpBudget(tok("heimdall.reset_fp_budget", "fp_budget", null, t0 + 34 * MIN), "principal:hub", t0 + 34 * MIN).ok).toBe(true)
    expect(await q(202, t0 + 35 * MIN)).toBe("tier_a")
  })
  it("a tampered ledger fails closed", async () => {
    await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("x.sh") } }), { seq: 1 }, deps())
    const f = path.join(process.env.HEIMDALL_RESPONSE_DIR!, "lane-state.json")
    const j = JSON.parse(fs.readFileSync(f, "utf8"))
    j.actions = []
    fs.writeFileSync(f, JSON.stringify(j))
    expect((await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("y.sh") } }), { seq: 2 }, deps())).reason).toBe("ledger_tampered_fail_closed")
  })
})

describe("Q15 operator allowlist (Commander-pinned, path + hash)", () => {
  it("changes need a Commander token bound to entry id + entry hash", () => {
    const f = tmpFile("nc", 0o755)
    const entry = { id: "nc-tool", kind: "binary", path: f, sha256: sha(f) }
    expect(changeAllowlist("add", entry, null)).toMatchObject({ ok: false, status: 403 })
    expect(changeAllowlist("add", entry, tok("heimdall.allowlist_add", "other"))).toMatchObject({ ok: false, status: 403 })
    const ref = sha256Hex(canonical({ id: "nc-tool", kind: "binary", path: f, sha256: sha(f) }))
    expect(changeAllowlist("add", entry, tok("heimdall.allowlist_add", "nc-tool", ref))).toMatchObject({ ok: true, rev: 1 })
    expect(changeAllowlist("add", { id: "home", kind: "directory", path: "/home/christian" }, tok("heimdall.allowlist_add", "home"))).toMatchObject({ ok: false, error: "directory_too_broad" })
    expect(changeAllowlist("add", { id: "x", kind: "binary", path: f }, null)).toMatchObject({ ok: false, error: "binary_requires_sha256" })
    expect(changeAllowlist("add", { id: "x", kind: "binary", path: f, sha256: sha(f), Extra: 1 }, null)).toMatchObject({ ok: false })
  })
  function addBinary(id: string, f: string) {
    const e = { id, kind: "binary" as const, path: f, sha256: sha(f) }
    return changeAllowlist("add", e, tok("heimdall.allowlist_add", id, sha256Hex(canonical(e))))
  }
  it("allowlisted binary: Tier A never touches it, suppression logged, budget not consumed", async () => {
    const f = tmpFile("nc2", 0o755)
    expect(addBinary("nc2", f).ok).toBe(true)
    for (let i = 0; i < 8; i++) {
      const d = await respondToSensorEvent(ev({ target: { type: "file", path: f } }), { seq: i }, deps())
      expect(d.reason).toBe("allowlisted_suppressed")
    }
    expect(fs.statSync(f).mode & 0o111).not.toBe(0)
    expect(laneSnapshot().budget.used.totalDay).toBe(0)
    expect(readAudit("sensor-response").filter((r) => r.data.reason === "allowlisted_suppressed").length).toBe(8)
  })
  it("replaced binary (hash changed) invalidates the entry and is contained", async () => {
    const f = tmpFile("nc3", 0o755)
    addBinary("nc3", f)
    fs.appendFileSync(f, "# trojaned\n")
    const d = await respondToSensorEvent(ev({ target: { type: "file", path: f } }), { seq: 1 }, deps())
    expect(d.decision).toBe("applied")
    expect(loadAllowlist().list.invalidated["nc3"]).toMatch(/^hash_changed:/)
    expect(loadState().state.flags.some((x) => x.flag === "allowlist_binary_replaced")).toBe(true)
  })
  it("directory entry: canonical prefix match, symlink escape is not a match and alerts", async () => {
    const root = path.join(dir, "tools")
    fs.mkdirSync(root)
    const e = { id: "tools", kind: "directory" as const, path: root }
    expect(changeAllowlist("add", e, tok("heimdall.allowlist_add", "tools", sha256Hex(canonical(e)))).ok).toBe(true)
    const inside = path.join(root, "payload.bin")
    fs.writeFileSync(inside, "x")
    expect(matchAllowlist({ path: inside }).match?.id).toBe("tools")
    const outside = tmpFile("outside.sh")
    fs.symlinkSync(outside, path.join(root, "escape.sh"))
    const m = matchAllowlist({ path: path.join(root, "escape.sh") })
    expect(m.match).toBeNull()
    expect(m.alerts[0].alert).toBe("allowlist_path_escape")
    expect(matchAllowlist({ path: path.join(root, "..", "files", "outside.sh") }).match).toBeNull()
    expect(matchAllowlist({ path: "/elsewhere/nc2" }).match).toBeNull() // name-only never matches
  })
  it("tampered allowlist file → allowlist_pin_mismatch, last known-good snapshot in force", () => {
    const f = tmpFile("nc4", 0o755)
    addBinary("nc4", f)
    const file = path.join(process.env.HEIMDALL_RESPONSE_DIR!, "operator-allowlist.json")
    const j = JSON.parse(fs.readFileSync(file, "utf8"))
    j.entries.push({ id: "malware", kind: "directory", path: "/opt/evil" })
    fs.writeFileSync(file, JSON.stringify(j))
    const l = loadAllowlist()
    expect(l.alerts[0].alert).toBe("allowlist_pin_mismatch")
    expect(l.list.entries.map((e) => e.id)).toEqual(["nc4"])
    expect(matchAllowlist({ path: "/opt/evil/x" }).match).toBeNull()
  })
})

describe("Q15 engagement mode", () => {
  const att = (over: Record<string, unknown> = {}) => ({
    schema: "heimdall.engagement.v1", engagement_id: "eng-001", operator_id: "christian",
    scope: { cidrs: ["10.50.0.0/24"], hosts: [] }, not_scope: { cidrs: [], hosts: [] },
    window: { start: new Date(Date.now() - MIN).toISOString(), end: new Date(Date.now() + 48 * 3600_000).toISOString() },
    tools: [{ path: "/opt/msf/msfvenom" }], ...over,
  })
  const enable = (a: any, now = Date.now()) => enableEngagement(a, tok("heimdall.engagement_enable", a.engagement_id, sha256Hex(canonical(a)), now), { defaultTtlMs: 8 * 3600_000, maxTtlMs: 24 * 3600_000 }, now)
  it("requires a Commander token bound to the attestation hash; 8 h default; 24 h cap", () => {
    const a = att()
    expect(enableEngagement(a, tok("heimdall.engagement_enable", "eng-001", "wrong"), { defaultTtlMs: 8 * 3600_000, maxTtlMs: 24 * 3600_000 })).toMatchObject({ ok: false, status: 403 })
    expect(enable(att({ max_ttl_ms: 25 * 3600_000 }))).toMatchObject({ ok: false, error: "max_ttl_exceeds_24h_cap" })
    const now = Date.now()
    const r = enable(a, now)
    expect(r.ok).toBe(true)
    expect(engagementState(now + 8 * 3600_000 - 1).active).toBe(true)
    expect(engagementState(now + 8 * 3600_000)).toMatchObject({ active: false, reason: "engagement_expired" })
  })
  it("children / drops of allowlisted tools are alert-only; non-allowlisted stays Tier A; isolation suppressed", async () => {
    expect(enable(att()).ok).toBe(true)
    const child = await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("dropped.bin"), parent_image: "/opt/msf/msfvenom" } }), { seq: 1 }, deps())
    expect(child.reason).toBe("engagement_suppressed")
    const dropped = await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("d2.bin") }, attrs: { dropped_by: "/opt/msf/msfvenom" } }), { seq: 2 }, deps())
    expect(dropped.reason).toBe("engagement_suppressed")
    const other = await respondToSensorEvent(ev({ target: { type: "file", path: tmpFile("other.bin") } }), { seq: 3 }, deps())
    expect(other.decision).toBe("applied")
    const iso = await respondToSensorEvent(ev({ requested_action: "isolate_network", tamper: true, target: { type: "network" } }), { seq: 4 }, deps())
    expect(iso.reason).toBe("engagement_isolation_suppressed")
    expect(calls.length).toBe(0)
    expect(laneSnapshot().budget.used.total15m).toBe(1) // only the real Tier A counted
  })
  it("clock rollback / tampered attestation → disabled + engagement_tamper; disable needs Commander", () => {
    const now = Date.now()
    expect(enable(att(), now)).toMatchObject({ ok: true })
    expect(engagementState(now - 10 * MIN)).toMatchObject({ active: false, tamper: true, reason: "engagement_tamper_clock_rollback" })
    expect(enable(att({ engagement_id: "eng-002" }), now)).toMatchObject({ ok: true })
    const f = path.join(process.env.HEIMDALL_RESPONSE_DIR!, "engagement.json")
    const j = JSON.parse(fs.readFileSync(f, "utf8"))
    j.expires_at += 100 * 3600_000
    fs.writeFileSync(f, JSON.stringify(j))
    expect(engagementState(now)).toMatchObject({ active: false, tamper: true })
    enable(att({ engagement_id: "eng-003" }), now)
    expect(disableEngagement(null).ok).toBe(false)
    expect(disableEngagement(tok("heimdall.engagement_disable", "eng-003")).ok).toBe(true)
  })
  it("refuses enable outside the attestation window", () => {
    expect(enable(att({ window: { start: new Date(Date.now() + 3600_000).toISOString(), end: new Date(Date.now() + 7200_000).toISOString() } }))).toMatchObject({ ok: false, error: "outside_attestation_window" })
  })
})

describe("Tier B (Commander token, never automatic, also for allowlisted tools)", () => {
  it("kill: refused without/with mis-bound token; real SIGKILL with a bound token", async () => {
    const v = spawnVictim()
    const target = { pid: v.pid, image: v.image }
    expect((await tierB("kill_process", target, null, null, "t", deps())).status).toBe(403)
    expect((await tierB("kill_process", target, tok("heimdall.tier_b.kill_process", "pid:1:"), null, "t", deps())).status).toBe(403)
    const exited = new Promise((r) => v.child.once("exit", (_c, sig) => r(sig)))
    const r = await tierB("kill_process", target, tok("heimdall.tier_b.kill_process", `pid:${v.pid}:`), null, "t", deps())
    expect(r.ok).toBe(true)
    expect(await exited).toBe("SIGKILL")
  })
  it("delete needs a token even for an allowlisted binary; wipe/config_change not implemented", async () => {
    const f = tmpFile("allowed-tool", 0o755)
    const e = { id: "allowed-tool", kind: "binary" as const, path: f, sha256: sha(f) }
    changeAllowlist("add", e, tok("heimdall.allowlist_add", "allowed-tool", sha256Hex(canonical(e))))
    expect((await tierB("delete_file", { path: f }, null, null, "t", deps())).status).toBe(403)
    expect(fs.existsSync(f)).toBe(true)
    expect((await tierB("delete_file", { path: f }, tok("heimdall.tier_b.delete_file", `path:${f}`), null, "t", deps())).ok).toBe(true)
    expect(fs.existsSync(f)).toBe(false)
    expect((await tierB("wipe", { path: f }, null, null, "t", deps())).status).toBe(501)
    expect((await tierB("config_change", {}, null, null, "t", deps())).status).toBe(501)
  })
})

describe("remote host → signed orders for the contain executor", () => {
  it("orders are queued, delivered once, acked by the sensor, and reversal orders queued", async () => {
    const d = await respondToSensorEvent(ev({ host: "WIN-DESK", target: { type: "process", pid: 4321, image: "C:\\Users\\c\\AppData\\Local\\Temp\\x.exe" } }), { seq: 1 }, deps())
    expect(d.decision).toBe("ordered")
    const o = takeOrders("s1")
    expect(o.map((x) => x.action_id)).toEqual([d.action_id])
    expect(takeOrders("s1")).toEqual([])
    expect(takeOrders("other")).toEqual([])
    await respondToSensorEvent(ev({ host: "WIN-DESK", category: "integrity", action_id: d.action_id, attrs: { action_result: "applied" } }), null, deps())
    expect(loadState().state.actions.find((a) => a.action_id === d.action_id)!.status).toBe("applied")
    expect((await reverseAction(d.action_id!, "principal:approver", deps())).ok).toBe(true)
    expect(takeOrders("s1").map((x) => x.type)).toEqual(["resume_process"])
  })
})
