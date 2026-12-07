#!/usr/bin/env node
/**
 * Anti-mock integrity tripwire + tamper-evident evidence logger (defensive, repo-local only).
 *
 *   npm run verify:integrity                                   verify (exit 1 on any violation)
 *   npm run verify:integrity -- --update-baseline --reason "…"  re-pin after an AUTHORIZED change
 *   npm run verify:integrity -- --verify-log                   check the evidence hash chain
 *
 * Rule A  hash integrity: every pinned real file must match its SHA-256 in
 *         docs/progress/INTEGRITY_BASELINE.json (missing or unpinned files also fail).
 * Rule B  anti-mock / anti-regression scan of live app/ components/ lib/ hooks/ scripts/
 *         (legacy/quarantine, tests and fixtures excluded): historical mock strings, random readings in
 *         telemetry/battery/RF/topology/autonomy/phone files, verified-real routes put back on
 *         SIMULATED_ROUTES, and default-off flips of TRUTH_LENS_GLYPH_ATTEST.
 * Rule C  on any violation, append a SHA-256 hash-chained JSONL record (prev_hash → entry_hash) to
 *         logs/integrity-tripwire.jsonl with the ET timestamp, file, expected vs actual hash, rule,
 *         last commit (sha, author, committer, date) and a unified diff snippet. Nothing is ever
 *         auto-reverted: the script exits non-zero so CI blocks the merge and the evidence stays.
 *
 * Options: --root <dir> (default: repo root), --baseline <file>, --log <file>, --json.
 * No network, no secrets, no writes outside the evidence log / baseline.
 */

import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))

// ------------------------------------------------------------------ configuration
/** Real files that must never silently change. Globs: a trailing "/*.ts" style suffix only. */
export const PINNED = [
  "app/page.tsx",
  "hooks/useRealPhoneSuite.ts",
  "app/intel/signals/_views/sigint.tsx",
  "app/dev/tests/_views/autonomy.tsx",
  "components/terminal/network-map.tsx",
  "components/CommandHub/PhoneSuite.tsx",
  "components/CommandHub/modules/RealPhoneSuite.tsx",
  "components/CommandHub/phone/PhoneFilesPanel.tsx",
  "components/CommandHub/phone/PhoneLogcatPanel.tsx",
  "components/CommandHub/phone/PhoneAppsPortsPanel.tsx",
  "app/ops/devices/_views/phone.tsx",
  "lib/graphene/adbTools.ts",
  "lib/phonesuite/adb-route-guard.ts",
  "lib/phonesuite/adb-client.ts",
  "lib/phonesuite/device-files.ts",
  "lib/phonesuite/real-adb-client.ts",
  "app/api/adb/**/route.ts",
  "lib/offsec/android-lab/*.ts",
  "app/offsec/android-lab/page.tsx",
  "app/api/offsec/android-lab/route.ts",
  "app/vault/obsidian/page.tsx",
  "lib/live/vault-view.ts",
  "app/ops/reports/page.tsx",
  "lib/status/simulated-routes.ts",
  "components/truth-lens/shared.tsx",
  "lib/truth-lens/pattern-tone.ts",
  "app/api/truth-lens/patterns/route.ts",
  "scripts/offsec-lab/sentinel.py",
  "scripts/truth-lens/engagement.py",
  "tests/no-fake-values.test.ts",
  "tests/anti-mock-tripwire.test.ts",
  "scripts/integrity/anti-mock-tripwire.mjs",
  // Kanban Investigator consent/scope gate (2026-11-27): a silent weakening of the person-case gate must trip CI.
  "lib/investigator/gate.ts",
  "app/api/investigator/route.ts",
  "tests/investigator.test.ts",
  // Security core (security batch 2026-11-27): auth, tokens, CSRF/CSP, audit, gates, sensor lane.
  "lib/security/api-auth.ts",
  "lib/security/commander-token.ts",
  "lib/security/scoped-tokens.ts",
  "lib/security/csrf.ts",
  "lib/security/csp.ts",
  "lib/security/audit-log.ts",
  "lib/security/module-id.ts",
  "lib/security/webhook-secret.ts",
  "middleware.ts",
  "lib/AutonomyGovernor.ts",
  "lib/selfHealing/Governor.ts",
  "lib/selfHealing/HealGate.ts",
  "lib/selfHealing/heal-actions.ts",
  "lib/shdl/constraint/sigma-c2.ts",
  "lib/shdl/constraint/lanes.ts",
  "lib/shdl/core/http.ts",
  "app/api/engines/heimdall/handshake/route.ts",
  "app/api/commander/token/route.ts",
  "app/api/shdl/approvals/route.ts",
  "lib/engines/root.ts",
  "scripts/hub-start.sh",
  "public/registry/modules.json",
  "lib/modules/registry.ts",
  "lib/dev-operator/actions.ts",
  "lib/live/shell.ts",
  "lib/live/shell-allowlist.ts",
  "lib/evidence/postgres-queries.ts",
  "lib/heimdall/eyes-only.ts",
  "lib/heimdall/sensor/*.ts",
  "lib/heimdall/response/*.ts",
  "app/api/security/sensor/ingest/route.ts",
  "app/api/security/sensor/actions/route.ts",
  "app/api/security/response/route.ts",
  "app/api/security/response/approval/route.ts",
  "app/api/security/ids/ingest/route.ts",
  "scripts/security/route-auth-inventory.mjs",
  "tests/route-auth-sweep.test.ts",
]

/** Routes verified real (2026-11-24 audit). Duplicated here on purpose: editing simulated-routes.ts alone cannot bypass Rule B. */
export const VERIFIED_REAL_ROUTES = [
  "/signal/beastwagon", "/dev/terminal?tab=prompt", "/dev/terminal?tab=linux", "/dev/terminal?tab=windows", "/dev/files?tab=explorer", "/dev/terminal?tab=conscious",
  "/dev/terminal?tab=terminal", "/dev/terminal", "/intel/cctv", "/intel/map?tab=erd", "/intel/osint?tab=osint", "/intel/osint", "/intel/comms?tab=messages", "/intel/comms",
  "/intel/signals?tab=sigint", "/intel/signals", "/vault/streams", "/dev/legacy-modules", "/settings/system", "/vault/obsidian",
  "/dev/editors?tab=markdown", "/dev/editors", "/overview/visualizations", "/ops/security?tab=network", "/ops/security", "/ops/security?tab=threats", "/ops/reports", "/ops/security?tab=healing",
  "/ops/devices?tab=phone", "/ops/devices", "/offsec/android-lab", "/dev/tests?tab=autonomy", "/",
]

/** Historical fabrications that were removed. Any return on a live code line is a violation. */
export const BANNED_STRINGS = [
  { re: /Mock vault data/, why: "obsidian-vault hardcoded sample notes" },
  { re: /Field Theory Notes/, why: "obsidian-vault fabricated note" },
  { re: /Ion Cannon Enhanced/, why: "fabricated battery technology string" },
  { re: /Simulate real-time updates/, why: "dashboard random CPU/mem/net" },
  { re: /["'`]Encrypted payload["'`]/, why: "SIGINT canned payload" },
  { re: /\bmockTests\b|\bmockLogs\b/, why: "ai-autonomy-tests fake runs" },
  { re: /level: \$\{\d+ \+ Math\.floor\(Math\.random/, why: "fabricated dumpsys battery template" },
  { re: /\bmock(Devices|Battery|Spectrum|Topology|Telemetry)\b/, why: "mock device/telemetry source" },
]

/** Files where a random-number call can only mean a fabricated reading. */
const SENSITIVE_PATH = /(telemetry|battery|rf|sigint|spectrum|rtlsdr|topology|network-map|autonomy|adb|phone|android-lab|obsidian|vault-view|reports)/i
const ID_USE = /toString\(36\)|\bid\b|Id\b|ID|nonce|uuid|jitter|backoff|key:|sessionId|requestId/i
const SCAN_DIRS = ["app", "components", "lib", "hooks", "scripts"]
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "legacy", "quarantine", "fixtures", "__pycache__", "local-data", "logs", "tests"])
const SRC = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/
const FLAG_FILES = [".env.example", "docker-compose.yml", "Dockerfile"]
/** Code that forces strict glyph attestation OFF (assignment / setdefault with a quoted off value). */
const GLYPH_FLIP = /(?:process\.env\.TRUTH_LENS_GLYPH_ATTEST|environ\[\s*["']TRUTH_LENS_GLYPH_ATTEST["']\s*\]|\bTRUTH_LENS_GLYPH_ATTEST)\s*(?:=|:|\?\?=)\s*["'](?:0|false|no|off)["']|setdefault\(\s*["']TRUTH_LENS_GLYPH_ATTEST["']\s*,\s*["'](?:0|false|no|off)["']/i
/** Env/compose files: TRUTH_LENS_GLYPH_ATTEST=0 / TRUTH_LENS_GLYPH_ATTEST: "off" / - TRUTH_LENS_GLYPH_ATTEST=no */
const GLYPH_FLIP_ENV = /^\s*-?\s*(?:ENV\s+)?TRUTH_LENS_GLYPH_ATTEST\s*[=:]\s*["']?(?:0|false|no|off)["']?\s*$/i
const SELF = "scripts/integrity/anti-mock-tripwire.mjs"
/** Unit tests legitimately exercise opt-outs and old strings; they are not live code. */
const TEST_FILE = /(^|\/)test_[^/]*\.py$|_test\.py$|\.(test|spec)\.(ts|tsx|js|jsx|mjs)$/

// ------------------------------------------------------------------ helpers
function parseArgs(argv) {
  const o = { update: false, verifyLog: false, json: false, reason: "", root: "", baseline: "", log: "" }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--update-baseline") o.update = true
    else if (a === "--verify-log") o.verifyLog = true
    else if (a === "--json") o.json = true
    else if (a === "--reason") o.reason = argv[++i] || ""
    else if (a === "--root") o.root = argv[++i] || ""
    else if (a === "--baseline") o.baseline = argv[++i] || ""
    else if (a === "--log") o.log = argv[++i] || ""
  }
  return o
}

export function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex")
}

/** "2026-11-24 01:30:00 ET (UTC-05:00)" — America/New_York wall time with its offset. */
export function etTimestamp(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "longOffset",
    }).formatToParts(d).map((p) => [p.type, p.value]),
  )
  const off = (parts.timeZoneName || "GMT").replace("GMT", "UTC") || "UTC"
  const hour = parts.hour === "24" ? "00" : parts.hour
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}:${parts.second} ET (${off === "UTC" ? "UTC+00:00" : off})`
}

function git(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 4 * 1024 * 1024 }).trim()
  } catch {
    return ""
  }
}

function walkDir(root, rel, out) {
  const abs = path.join(root, rel)
  let entries = []
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name) || e.name.endsWith("quarantine")) continue
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) walkDir(root, r, out)
    else if (SRC.test(e.name)) out.push(r)
  }
  return out
}

/** Expand PINNED (supports "dir/**\/name" and "dir/*.ext"). */
export function expandPinned(root, pinned = PINNED) {
  const out = new Set()
  for (const p of pinned) {
    if (p.includes("/**/")) {
      const [base, tail] = p.split("/**/")
      const files = []
      ;(function rec(rel) {
        let es = []
        try {
          es = fs.readdirSync(path.join(root, rel), { withFileTypes: true })
        } catch {
          return
        }
        for (const e of es) {
          const r = `${rel}/${e.name}`
          if (e.isDirectory()) rec(r)
          else if (e.name === tail) files.push(r)
        }
      })(base)
      files.forEach((f) => out.add(f))
    } else if (p.includes("*")) {
      const dir = path.posix.dirname(p)
      const ext = path.posix.basename(p).replace("*", "")
      try {
        for (const n of fs.readdirSync(path.join(root, dir))) if (n.endsWith(ext)) out.add(`${dir}/${n}`)
      } catch {
        /* missing dir: nothing to pin */
      }
    } else out.add(p)
  }
  return [...out].sort()
}

function isComment(line) {
  const t = line.trim()
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*") || t.startsWith("#")
}

function hashFile(root, rel) {
  try {
    return sha256(fs.readFileSync(path.join(root, rel)))
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ rules
export function ruleA(root, baseline) {
  const v = []
  const pinnedNow = expandPinned(root)
  const files = baseline?.files || {}
  for (const [rel, expected] of Object.entries(files)) {
    const actual = hashFile(root, rel)
    if (actual === null) v.push({ rule: "A:hash-integrity", file: rel, expected_sha256: expected, actual_sha256: null, detail: "pinned file is missing" })
    else if (actual !== expected) v.push({ rule: "A:hash-integrity", file: rel, expected_sha256: expected, actual_sha256: actual, detail: "pinned file changed without an authorized baseline update" })
  }
  for (const rel of pinnedNow) {
    if (!(rel in files) && hashFile(root, rel) !== null) v.push({ rule: "A:hash-integrity", file: rel, expected_sha256: null, actual_sha256: hashFile(root, rel), detail: "file matches the pin list but is not in the baseline" })
  }
  return v
}

export function ruleB(root) {
  const v = []
  const files = []
  for (const d of SCAN_DIRS) walkDir(root, d, files)
  for (const rel of files) {
    if (rel === SELF || TEST_FILE.test(rel)) continue
    let lines
    try {
      lines = fs.readFileSync(path.join(root, rel), "utf8").split("\n")
    } catch {
      continue
    }
    const sensitive = SENSITIVE_PATH.test(rel)
    lines.forEach((line, i) => {
      if (isComment(line)) return
      for (const b of BANNED_STRINGS) {
        if (b.re.test(line)) v.push({ rule: "B:banned-mock", file: rel, line: i + 1, detail: `${b.why}: ${line.trim().slice(0, 160)}` })
      }
      if (sensitive && /Math\.random\s*\(/.test(line) && !ID_USE.test(line)) {
        v.push({ rule: "B:fabricated-random", file: rel, line: i + 1, detail: `random-number call in a telemetry/battery/RF/topology/autonomy/phone file: ${line.trim().slice(0, 160)}` })
      }
      if (GLYPH_FLIP.test(line)) v.push({ rule: "B:default-off-flip", file: rel, line: i + 1, detail: `TRUTH_LENS_GLYPH_ATTEST forced off: ${line.trim().slice(0, 160)}` })
    })
  }
  for (const rel of FLAG_FILES) {
    let src = ""
    try {
      src = fs.readFileSync(path.join(root, rel), "utf8")
    } catch {
      continue
    }
    src.split("\n").forEach((line, i) => {
      if (line.trim().startsWith("#")) return
      if (GLYPH_FLIP_ENV.test(line) || GLYPH_FLIP.test(line)) v.push({ rule: "B:default-off-flip", file: rel, line: i + 1, detail: `TRUTH_LENS_GLYPH_ATTEST forced off: ${line.trim().slice(0, 160)}` })
    })
  }
  // stale SIMULATED_ROUTES: a verified-real route put back on the banner list
  const simRel = "lib/status/simulated-routes.ts"
  try {
    const src = fs.readFileSync(path.join(root, simRel), "utf8")
    const start = src.indexOf("SIMULATED_ROUTES")
    const open = src.indexOf("{", start)
    const close = src.indexOf("\n}", open)
    const body = start >= 0 && open > 0 && close > open ? src.slice(open, close) : ""
    const keys = [...body.matchAll(/^\s*["']([^"']+)["']\s*:/gm)].map((m) => m[1])
    for (const k of keys) {
      if (VERIFIED_REAL_ROUTES.includes(k)) v.push({ rule: "B:stale-simulated-route", file: simRel, detail: `verified-real route ${k} is back on SIMULATED_ROUTES (DEMO banner on a live page)` })
    }
  } catch {
    v.push({ rule: "B:stale-simulated-route", file: simRel, detail: "simulated-routes.ts is missing" })
  }
  // engagement strict-by-default must stay strict
  try {
    const eng = fs.readFileSync(path.join(root, "scripts/truth-lens/engagement.py"), "utf8")
    if (!/TRUTH_LENS_GLYPH_ATTEST", ""\)\.strip\(\)\.lower\(\) not in \("0", "false", "no", "off"\)/.test(eng)) {
      v.push({ rule: "B:default-off-flip", file: "scripts/truth-lens/engagement.py", detail: "strict glyph attestation default changed" })
    }
  } catch {
    /* engagement.py absent in this checkout (Rule A reports missing pins) */
  }
  return v
}

// ------------------------------------------------------------------ evidence log (Rule C)
function canonical(obj) {
  if (Array.isArray(obj)) return `[${obj.map(canonical).join(",")}]`
  if (obj && typeof obj === "object") return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`
  return JSON.stringify(obj)
}

export function entryHash(prevHash, entry) {
  const { entry_hash: _drop, ...rest } = entry
  return sha256(`${prevHash}\n${canonical({ ...rest, prev_hash: prevHash })}`)
}

function lastHash(logFile) {
  try {
    const lines = fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean)
    if (!lines.length) return "GENESIS"
    return JSON.parse(lines[lines.length - 1]).entry_hash || "GENESIS"
  } catch {
    return "GENESIS"
  }
}

function commitInfo(root, file) {
  const fmt = "%H%x1f%an <%ae>%x1f%cn <%ce>%x1f%cI%x1f%s"
  const head = git(root, ["log", "-1", `--format=${fmt}`])
  const touch = file ? git(root, ["log", "-1", `--format=${fmt}`, "--", file]) : ""
  const parse = (s) => {
    if (!s) return null
    const [sha, author, committer, date, subject] = s.split("\x1f")
    return { sha, author, committer, date, subject }
  }
  return { head: parse(head), last_touching_file: parse(touch) }
}

function diffSnippet(root, file) {
  if (!file) return ""
  let d = git(root, ["diff", "--no-color", "-U2", "HEAD", "--", file])
  if (!d) d = git(root, ["log", "-1", "-p", "--no-color", "-U2", "--format=commit %H", "--", file])
  return d.slice(0, 6000)
}

export function appendEvidence(root, logFile, violations, now = new Date()) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true })
  let prev = lastHash(logFile)
  const written = []
  for (const v of violations) {
    const entry = {
      ts_et: etTimestamp(now),
      ts_utc: now.toISOString(),
      rule: v.rule,
      file: v.file || null,
      line: v.line ?? null,
      expected_sha256: v.expected_sha256 ?? null,
      actual_sha256: v.actual_sha256 ?? null,
      detail: v.detail,
      git: commitInfo(root, v.file),
      diff: diffSnippet(root, v.file),
      ci: process.env.GITHUB_ACTIONS ? { run_id: process.env.GITHUB_RUN_ID || null, ref: process.env.GITHUB_REF || null, actor: process.env.GITHUB_ACTOR || null } : null,
      prev_hash: prev,
    }
    entry.entry_hash = entryHash(prev, entry)
    fs.appendFileSync(logFile, JSON.stringify(entry) + "\n", { mode: 0o600 })
    prev = entry.entry_hash
    written.push(entry)
  }
  return written
}

/** Verify the evidence chain. Returns { ok, entries, brokenAt }. */
export function verifyLog(logFile) {
  let lines = []
  try {
    lines = fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean)
  } catch {
    return { ok: true, entries: 0, brokenAt: null }
  }
  let prev = "GENESIS"
  for (let i = 0; i < lines.length; i++) {
    let e
    try {
      e = JSON.parse(lines[i])
    } catch {
      return { ok: false, entries: lines.length, brokenAt: i + 1 }
    }
    if (e.prev_hash !== prev || entryHash(prev, e) !== e.entry_hash) return { ok: false, entries: lines.length, brokenAt: i + 1 }
    prev = e.entry_hash
  }
  return { ok: true, entries: lines.length, brokenAt: null }
}

// ------------------------------------------------------------------ baseline
export function buildBaseline(root, reason) {
  const files = {}
  for (const rel of expandPinned(root)) {
    const h = hashFile(root, rel)
    if (h) files[rel] = h
  }
  return {
    version: 1,
    description: "SHA-256 pins of verified-real Command Hub files. Update ONLY with `npm run verify:integrity -- --update-baseline --reason \"…\"` in the same commit as an authorized change.",
    generated_at_et: etTimestamp(),
    updated_by: git(root, ["config", "user.name"]) || process.env.USER || "unknown",
    base_commit: git(root, ["rev-parse", "HEAD"]) || null,
    reason: reason || "authorized baseline update",
    files,
  }
}

// ------------------------------------------------------------------ main
export function run(argv = process.argv.slice(2)) {
  const o = parseArgs(argv)
  const root = path.resolve(o.root || path.join(HERE, "..", ".."))
  const baselineFile = path.resolve(root, o.baseline || "docs/progress/INTEGRITY_BASELINE.json")
  const logFile = path.resolve(root, o.log || "logs/integrity-tripwire.jsonl")
  const say = (m) => !o.json && process.stdout.write(`${m}\n`)

  if (o.verifyLog) {
    const r = verifyLog(logFile)
    say(r.ok ? `evidence chain OK (${r.entries} entries) — ${path.relative(root, logFile)}` : `EVIDENCE CHAIN BROKEN at line ${r.brokenAt} — the log was edited`)
    if (o.json) process.stdout.write(JSON.stringify(r) + "\n")
    return r.ok ? 0 : 2
  }

  if (o.update) {
    // Never re-pin over live mock regressions: Rule B must be clean first.
    const b = ruleB(root)
    if (b.length) {
      appendEvidence(root, logFile, b)
      say(`refusing to update baseline: ${b.length} anti-mock violation(s) (evidence appended to ${path.relative(root, logFile)})`)
      for (const x of b) say(`  ✗ [${x.rule}] ${x.file}${x.line ? `:${x.line}` : ""} — ${x.detail}`)
      return 1
    }
    const base = buildBaseline(root, o.reason)
    fs.mkdirSync(path.dirname(baselineFile), { recursive: true })
    fs.writeFileSync(baselineFile, JSON.stringify(base, null, 2) + "\n")
    say(`baseline updated: ${Object.keys(base.files).length} files pinned → ${path.relative(root, baselineFile)} (${base.generated_at_et})`)
    return 0
  }

  let baseline = null
  try {
    baseline = JSON.parse(fs.readFileSync(baselineFile, "utf8"))
  } catch {
    const v = [{ rule: "A:hash-integrity", file: path.relative(root, baselineFile), detail: "integrity baseline missing or unreadable" }]
    appendEvidence(root, logFile, v)
    say("✗ integrity baseline missing or unreadable")
    return 1
  }
  const violations = [...ruleA(root, baseline), ...ruleB(root)]
  const pinned = Object.keys(baseline.files || {}).length
  if (!violations.length) {
    say(`✓ anti-mock integrity OK — ${pinned} pinned files match, 0 banned-mock matches, 0 stale banners (${etTimestamp()})`)
    if (o.json) process.stdout.write(JSON.stringify({ ok: true, pinned, violations: [] }) + "\n")
    return 0
  }
  const written = appendEvidence(root, logFile, violations)
  say(`✗ ANTI-MOCK TRIPWIRE: ${violations.length} violation(s). Evidence appended (hash-chained) to ${path.relative(root, logFile)}. Nothing was reverted.`)
  for (const x of violations) say(`  ✗ [${x.rule}] ${x.file || ""}${x.line ? `:${x.line}` : ""} — ${x.detail}`)
  say("If this change is authorized, re-pin in the same commit: npm run verify:integrity -- --update-baseline --reason \"…\"")
  if (o.json) process.stdout.write(JSON.stringify({ ok: false, pinned, violations, evidence: written.map((w) => w.entry_hash) }) + "\n")
  return 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run()
}
