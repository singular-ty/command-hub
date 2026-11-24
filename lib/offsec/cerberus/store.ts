/**
 * Cerberus Sentinel — hub-side reader/verifier for on-disk runs + the Heimdall defensive feed.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED / IMPLEMENTED.
 *
 * Runs are written by scripts/offsec-lab/sentinel.py (`selftest --hub-root <hub>` or a real deployment) into
 *   data/offsec/cerberus/runs/<runId>/{summary.json, containment-ledger.jsonl, alerts.jsonl, heimdall-feed.jsonl, referral/}
 * Hash-chained JSONL (CJL1): {"v":1,"prevHash","hash","body"} with hash = sha256(prevHash + body), body stored as
 * text, so this verifier is byte-exact with the Python one without re-serialising anything.
 *
 * The hub never mutates enforcement. Containment runs in sentinel.py behind the engagement ladder + strict AXA1
 * tokens; hack-back is refused (18 U.S.C. § 1030). The hub reads, verifies, exports, and appends feed entries.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"

export const SEVERITIES = ["info", "low", "medium", "high", "critical"] as const
export type Severity = (typeof SEVERITIES)[number]

export interface ChainVerify {
  ok: boolean
  entries: number
  problems: string[]
  head: string
}

export interface ReferralVerify {
  ok: boolean
  problems: string[]
  attachments: number
  packetId?: string
}

export interface RunSummary {
  runId: string
  createdUtc: string | null
  enforcement: string | null
  alerts: number
  alertRules: string[]
  actionsExecuted: number
  framesCaptured: number | null
  allChecksPass: boolean | null
  checks: Record<string, boolean>
  ledger: ChainVerify
  referral: ReferralVerify | null
}

export const CFAA_REFUSAL =
  "refused: Cerberus acts only on our own systems. Accessing or attacking someone else's computer ('hack-back') is a federal crime under 18 U.S.C. § 1030; refer the evidence packet to FBI/IC3 or CISA instead."

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export function cerberusRoot(): string {
  return process.env.CERBERUS_DATA_DIR?.trim() || path.join(process.cwd(), "data", "offsec", "cerberus")
}
export const runsDir = () => path.join(cerberusRoot(), "runs")
export const feedFile = () => path.join(cerberusRoot(), "heimdall-feed.jsonl")

export function safeRunDir(runId: string): string | null {
  if (!SAFE_ID.test(runId) || runId.includes("..")) return null
  const dir = path.join(runsDir(), runId)
  return path.dirname(dir) === runsDir() && fs.existsSync(dir) && fs.statSync(dir).isDirectory() ? dir : null
}

const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex")
export const sha256File = (p: string) => sha256(fs.readFileSync(p))

function lines(file: string): string[] {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim())
}

/** Canonical JSON (sorted keys, no spaces) — what hub-appended bodies use. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`
}

export function verifyChain(file: string): ChainVerify {
  let prev = "genesis"
  let n = 0
  const problems: string[] = []
  for (const line of lines(file)) {
    n++
    let e: { prevHash?: string; hash?: string; body?: string }
    try {
      e = JSON.parse(line)
    } catch {
      problems.push(`entry ${n}: not JSON`)
      break
    }
    if (e.prevHash !== prev) {
      problems.push(`entry ${n}: prevHash break`)
      break
    }
    if (sha256(prev + (e.body ?? "")) !== e.hash) {
      problems.push(`entry ${n}: hash mismatch (tampered)`)
      break
    }
    prev = e.hash as string
  }
  return { ok: problems.length === 0, entries: n, problems, head: prev }
}

export function readChainBodies<T = Record<string, unknown>>(file: string): T[] {
  const out: T[] = []
  for (const line of lines(file)) {
    try {
      out.push(JSON.parse(JSON.parse(line).body) as T)
    } catch {
      /* a corrupt line is reported by verifyChain, not hidden */
    }
  }
  return out
}

export function appendChain(file: string, kind: string, fields: Record<string, unknown>): Record<string, unknown> {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const all = lines(file)
  const prev = all.length ? (JSON.parse(all[all.length - 1]).hash as string) : "genesis"
  const v = verifyChain(file)
  if (!v.ok) throw new Error(`refusing to append to a broken chain: ${v.problems[0]}`)
  const body = { seq: all.length + 1, ts: new Date().toISOString(), kind, ...fields }
  const text = canonical(body)
  const line = JSON.stringify({ v: 1, prevHash: prev, hash: sha256(prev + text), body: text })
  fs.appendFileSync(file, line + "\n", { mode: 0o600 })
  return body
}

export function verifyReferral(dir: string): ReferralVerify {
  const problems: string[] = []
  let seal: { packet_sha256?: string; brief_sha256?: string; hmac_sha256?: string | null }
  let raw: Buffer
  try {
    seal = JSON.parse(fs.readFileSync(path.join(dir, "SEAL"), "utf8"))
    raw = fs.readFileSync(path.join(dir, "referral_packet.json"))
  } catch (e) {
    return { ok: false, problems: [`unreadable packet: ${(e as Error).message}`], attachments: 0 }
  }
  if (sha256(raw) !== seal.packet_sha256) problems.push("referral_packet.json changed after sealing")
  const brief = path.join(dir, "REFERRAL_BRIEF.md")
  if (fs.existsSync(brief) && sha256File(brief) !== seal.brief_sha256) problems.push("REFERRAL_BRIEF.md changed after sealing")
  if (seal.hmac_sha256) {
    const key = process.env.OFFSEC_EVIDENCE_KEY
    if (!key) problems.push("packet is HMAC-sealed; set OFFSEC_EVIDENCE_KEY to verify it")
    else {
      const want = crypto.createHmac("sha256", key).update(raw).digest("hex")
      const a = Buffer.from(want)
      const b = Buffer.from(String(seal.hmac_sha256))
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) problems.push("HMAC seal mismatch")
    }
  }
  let packet: { packet_id?: string; attachments?: { path: string; sha256: string }[] }
  try {
    packet = JSON.parse(raw.toString("utf8"))
  } catch {
    return { ok: false, problems: [...problems, "referral_packet.json is not valid JSON"], attachments: 0 }
  }
  const listed = new Map((packet.attachments || []).map((a) => [a.path, a]))
  for (const [p, a] of listed) {
    const f = path.join(dir, p)
    if (!p.startsWith("attachments/") || p.includes("..")) problems.push(`illegal attachment path ${p}`)
    else if (!fs.existsSync(f)) problems.push(`missing attachment ${p}`)
    else if (sha256File(f) !== a.sha256) problems.push(`hash mismatch ${p}`)
  }
  const attDir = path.join(dir, "attachments")
  if (fs.existsSync(attDir)) {
    for (const name of fs.readdirSync(attDir).sort()) {
      const rel = `attachments/${name}`
      if (!listed.has(rel)) problems.push(`unlisted attachment added ${rel}`)
    }
  }
  for (const name of ["containment-ledger.jsonl", "alerts.jsonl", "heimdall-feed.jsonl"]) {
    const f = path.join(attDir, name)
    if (fs.existsSync(f)) {
      const v = verifyChain(f)
      if (!v.ok) problems.push(`${name}: ${v.problems[0]}`)
    }
  }
  return { ok: problems.length === 0, problems, attachments: listed.size, packetId: packet.packet_id }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T
  } catch {
    return null
  }
}

type PySummary = {
  run_id?: string
  created_utc?: string
  enforcement?: { mode?: string }
  alerts?: number
  alert_rules?: string[]
  actions_executed?: number
  frames_captured?: number
  all_checks_pass?: boolean
  checks?: Record<string, boolean>
}

export function summarizeRun(runId: string): RunSummary | null {
  const dir = safeRunDir(runId)
  if (!dir) return null
  const s = readJson<PySummary>(path.join(dir, "summary.json")) || {}
  const refDir = path.join(dir, "referral")
  return {
    runId,
    createdUtc: s.created_utc ?? null,
    enforcement: s.enforcement?.mode ?? null,
    alerts: s.alerts ?? readChainBodies(path.join(dir, "alerts.jsonl")).length,
    alertRules: s.alert_rules ?? [],
    actionsExecuted: s.actions_executed ?? 0,
    framesCaptured: s.frames_captured ?? null,
    allChecksPass: typeof s.all_checks_pass === "boolean" ? s.all_checks_pass : null,
    checks: s.checks ?? {},
    ledger: verifyChain(path.join(dir, "containment-ledger.jsonl")),
    referral: fs.existsSync(refDir) ? verifyReferral(refDir) : null,
  }
}

export function listRuns(): RunSummary[] {
  if (!fs.existsSync(runsDir())) return []
  return fs
    .readdirSync(runsDir())
    .filter((n) => SAFE_ID.test(n))
    .map(summarizeRun)
    .filter((r): r is RunSummary => r !== null)
    .sort((a, b) => (b.createdUtc || b.runId).localeCompare(a.createdUtc || a.runId))
}

export type LedgerBody = {
  seq: number
  ts: string
  kind: string
  op?: string
  target?: string
  action_id?: string
  rule?: string
  decision?: string
  reason?: string
  signer?: string
  backend?: string
  executed?: boolean
  latency_ms_from_detect?: number | null
  result?: Record<string, unknown>
}

export function runDetail(runId: string) {
  const dir = safeRunDir(runId)
  if (!dir) return null
  const summary = summarizeRun(runId) as RunSummary
  const keep = new Set(["action", "rollback", "refused", "planned", "skipped", "rollback_refused", "start", "stop", "error"])
  const timeline = readChainBodies<LedgerBody>(path.join(dir, "containment-ledger.jsonl"))
    .filter((b) => keep.has(b.kind))
    .map((b) => ({
      seq: b.seq,
      ts: b.ts,
      kind: b.kind,
      op: b.op ?? null,
      target: b.target ?? null,
      actionId: b.action_id ?? null,
      rule: b.rule ?? null,
      decision: b.decision ?? null,
      signer: b.signer ?? null,
      backend: b.backend ?? (b.result?.backend as string | undefined) ?? null,
      detectToContainMs: b.latency_ms_from_detect ?? null,
      reason: b.reason ? String(b.reason).slice(0, 200) : null,
    }))
  const alerts = readChainBodies<Record<string, unknown>>(path.join(dir, "alerts.jsonl")).map((a) => ({
    alertId: a.alert_id,
    ts: a.ts,
    rule: a.rule,
    severity: a.severity,
    attack: a.attack,
    srcIp: a.src_ip,
    dstPort: a.dst_port,
    evidence: a.evidence,
  }))
  return { summary, timeline, alerts, alertsChain: verifyChain(path.join(dir, "alerts.jsonl")) }
}

/** The packet JSON for download — only when it verifies. */
export function exportReferral(runId: string): { ok: true; packet: unknown } | { ok: false; error: string; problems?: string[] } {
  const dir = safeRunDir(runId)
  if (!dir) return { ok: false, error: "unknown_run" }
  const ref = path.join(dir, "referral")
  if (!fs.existsSync(ref)) return { ok: false, error: "no_referral" }
  const v = verifyReferral(ref)
  if (!v.ok) return { ok: false, error: "referral_failed_verification", problems: v.problems }
  return { ok: true, packet: JSON.parse(fs.readFileSync(path.join(ref, "referral_packet.json"), "utf8")) }
}

export interface FeedInput {
  severity: string
  message: string
  rule?: string
  attack?: string
  source?: string
  srcIp?: string
}

export function validateFeedInput(i: FeedInput): { ok: true; value: Required<Pick<FeedInput, "severity" | "message" | "source">> & FeedInput } | { ok: false; error: string } {
  if (!SEVERITIES.includes(i.severity as Severity)) return { ok: false, error: "severity must be one of info|low|medium|high|critical" }
  const message = String(i.message || "").trim()
  if (!message || message.length > 300) return { ok: false, error: "message required (1-300 chars)" }
  const short = (s?: string, n = 80) => (s === undefined || s === null ? undefined : String(s).slice(0, n))
  return {
    ok: true,
    value: { severity: i.severity, message, rule: short(i.rule, 40), attack: short(i.attack, 120), source: short(i.source, 60) || "hub-operator", srcIp: short(i.srcIp, 64) },
  }
}

export function pushFeed(i: FeedInput) {
  const v = validateFeedInput(i)
  if (!v.ok) return v
  const body = appendChain(feedFile(), "heimdall_alert", { origin: "hub", ...v.value })
  return { ok: true as const, entry: body }
}

/** Copy a run's Heimdall entries into the hub feed once (dedupe key runId:seq). Run chain must verify first. */
export function ingestRun(runId: string) {
  const dir = safeRunDir(runId)
  if (!dir) return { ok: false as const, error: "unknown_run" }
  const src = path.join(dir, "heimdall-feed.jsonl")
  const v = verifyChain(src)
  if (!v.ok) return { ok: false as const, error: "run_feed_failed_verification", problems: v.problems }
  const seen = new Set(readChainBodies<{ ref?: string }>(feedFile()).map((b) => b.ref).filter(Boolean))
  let added = 0
  for (const b of readChainBodies<Record<string, unknown>>(src)) {
    const ref = `${runId}:${b.seq}`
    if (seen.has(ref)) continue
    const { seq: _s, ts, kind, ...rest } = b
    appendChain(feedFile(), String(kind), { origin: "sentinel", ref, sourceTs: ts, ...rest })
    added++
  }
  return { ok: true as const, added, runChain: v }
}

export function readFeed(limit = 200) {
  const all = readChainBodies<Record<string, unknown>>(feedFile())
  return { verify: verifyChain(feedFile()), total: all.length, entries: all.slice(-Math.max(1, Math.min(limit, 1000))).reverse() }
}
