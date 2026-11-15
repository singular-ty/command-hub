/**
 * Real AI/autonomy test runs for /ai-autonomy-tests.
 *
 * Runs the repository's own vitest suites that cover autonomy-related code
 * (brain-hemisphere, GhostRelay, Heimdall health, replay, scope ladder, router,
 * defense proposals, threat engine — and SHDL / governor / self-healing suites
 * once those land) with the JSON reporter, and stores each run under
 * local-data/test-runs/. The page renders those stored results with their run
 * timestamp. No hardcoded "drift scores": the numbers shown are pass/fail
 * counts and rates computed from the runner's output.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"
import { runFile } from "@/lib/live/exec"

export const AUTONOMY_SUITE_RE =
  /(autonomy|governor|heal|drift|sigma|shdl|brain|ghostrelay|heimdall|replay|scope-ladder|compute-router|defense-proposals|threat-engine)/i

const RUN_DIR = () => path.join(process.cwd(), "local-data", "test-runs")
const MAX_HISTORY = 20

export interface SuiteFailure {
  title: string
  message: string
}

export interface SuiteResult {
  file: string
  passed: number
  failed: number
  skipped: number
  total: number
  passRatePct: number | null
  failRatePct: number | null
  durationMs: number | null
  status: "pass" | "fail" | "skipped" | "error"
  failures: SuiteFailure[]
}

export interface AutonomyRun {
  id: string
  startedAt: string
  finishedAt: string
  runner: string
  argv: string[]
  success: boolean
  suites: SuiteResult[]
  totals: { passed: number; failed: number; skipped: number; total: number }
  error: string | null
}

/** Autonomy-related suites present in tests/ (names come from readdir, never from user input). */
export function listAutonomySuites(root = process.cwd()): string[] {
  try {
    return fs
      .readdirSync(path.join(root, "tests"))
      .filter((f) => f.endsWith(".test.ts") && AUTONOMY_SUITE_RE.test(f))
      .sort()
      .map((f) => `tests/${f}`)
  } catch {
    return []
  }
}

type VitestAssertion = { title?: string; fullName?: string; status?: string; failureMessages?: string[] }
type VitestFile = { name?: string; status?: string; message?: string; startTime?: number; endTime?: number; assertionResults?: VitestAssertion[] }

/** Parse vitest's `--reporter=json` output into per-suite results. */
export function parseVitestJson(raw: string, root = process.cwd()): { success: boolean; suites: SuiteResult[] } | null {
  let j: { success?: boolean; testResults?: VitestFile[] }
  try {
    j = JSON.parse(raw)
  } catch {
    return null
  }
  if (!j || !Array.isArray(j.testResults)) return null
  const suites = j.testResults.map((f): SuiteResult => {
    const a = f.assertionResults || []
    const passed = a.filter((x) => x.status === "passed").length
    const failed = a.filter((x) => x.status === "failed").length
    const skipped = a.filter((x) => x.status === "skipped" || x.status === "pending" || x.status === "todo").length
    const ran = passed + failed
    const file = f.name ? path.relative(root, f.name) || f.name : "unknown"
    const failures = a
      .filter((x) => x.status === "failed")
      .map((x) => ({ title: x.fullName || x.title || "test", message: (x.failureMessages || []).join("\n").slice(0, 600) }))
    if (f.status === "failed" && !a.length && f.message) failures.push({ title: "suite failed to load", message: f.message.slice(0, 600) })
    return {
      file,
      passed,
      failed,
      skipped,
      total: a.length,
      passRatePct: ran ? Number(((passed / ran) * 100).toFixed(1)) : null,
      failRatePct: ran ? Number(((failed / ran) * 100).toFixed(1)) : null,
      durationMs: f.startTime && f.endTime ? f.endTime - f.startTime : null,
      status: failures.length ? (a.length ? "fail" : "error") : ran ? "pass" : "skipped",
      failures,
    }
  })
  return { success: !!j.success, suites }
}

export function totalsOf(suites: SuiteResult[]) {
  return suites.reduce(
    (t, s) => ({ passed: t.passed + s.passed, failed: t.failed + s.failed, skipped: t.skipped + s.skipped, total: t.total + s.total }),
    { passed: 0, failed: 0, skipped: 0, total: 0 },
  )
}

let running = false

/** Run the autonomy suites (or a subset that must already be in listAutonomySuites). */
export async function runAutonomySuites(only?: string[], root = process.cwd()): Promise<AutonomyRun> {
  const all = listAutonomySuites(root)
  const files = only && only.length ? all.filter((f) => only.includes(f)) : all
  const startedAt = new Date().toISOString()
  const id = `run-${Date.now()}`
  const bin = path.join(root, "node_modules", ".bin", "vitest")
  const outFile = path.join(RUN_DIR(), `${id}.vitest.json`)
  const base = { id, startedAt, runner: "vitest --reporter=json", argv: [] as string[] }
  const fail = (error: string): AutonomyRun => ({
    ...base,
    finishedAt: new Date().toISOString(),
    success: false,
    suites: [],
    totals: { passed: 0, failed: 0, skipped: 0, total: 0 },
    error,
  })
  if (running) return fail("a test run is already in progress")
  if (!files.length) return fail("no matching autonomy suites in tests/")
  if (!fs.existsSync(bin)) return fail("vitest is not installed on this host (devDependencies missing — run npm ci)")
  running = true
  try {
    fs.mkdirSync(RUN_DIR(), { recursive: true, mode: 0o700 })
    const argv = ["run", "--reporter=json", `--outputFile=${outFile}`, ...files]
    const r = await runFile(bin, argv, {
      timeoutMs: 180_000,
      maxOut: 2_000_000,
      cwd: root,
      env: { ...process.env, HUB_AUTONOMY_RUN: "1", CI: "1" },
    })
    let raw = ""
    try {
      raw = fs.readFileSync(outFile, "utf8")
    } catch {
      raw = ""
    }
    const parsed = parseVitestJson(raw, root)
    if (!parsed) return { ...fail(`vitest produced no JSON: ${(r.error || r.stderr || "").slice(0, 400)}`), argv: [bin, ...argv] }
    const run: AutonomyRun = {
      ...base,
      argv: [bin, ...argv],
      finishedAt: new Date().toISOString(),
      success: parsed.success,
      suites: parsed.suites,
      totals: totalsOf(parsed.suites),
      error: null,
    }
    saveRun(run)
    return run
  } finally {
    running = false
  }
}

function historyFile() {
  return path.join(RUN_DIR(), "autonomy-history.json")
}

export function readRuns(): AutonomyRun[] {
  try {
    const v = JSON.parse(fs.readFileSync(historyFile(), "utf8"))
    return Array.isArray(v) ? (v as AutonomyRun[]) : []
  } catch {
    return []
  }
}

function saveRun(run: AutonomyRun) {
  const runs = [run, ...readRuns()].slice(0, MAX_HISTORY)
  fs.writeFileSync(historyFile(), JSON.stringify(runs, null, 2), { mode: 0o600 })
}
