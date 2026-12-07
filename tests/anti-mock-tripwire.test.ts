/**
 * Anti-mock integrity tripwire (scripts/integrity/anti-mock-tripwire.mjs):
 *  - passes on the current repo against docs/progress/INTEGRITY_BASELINE.json
 *  - detects tampering of a pinned file in a temp fixture (Rule A) with expected vs actual hash
 *  - detects banned mock reintroductions, fabricated randoms, stale DEMO banners and glyph-attest flips (Rule B)
 *  - appends hash-chained evidence with git attribution and verifies / breaks the chain (Rule C)
 *  - CI + npm wiring and gitignored evidence log
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import * as twModule from "../scripts/integrity/anti-mock-tripwire.mjs"

// Plain ESM script (no .d.ts); treat its exports loosely in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tw = twModule as any

const ROOT = process.cwd()
const SCRIPT = path.join(ROOT, "scripts/integrity/anti-mock-tripwire.mjs")

function fixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tripwire-"))
  const put = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), body)
  }
  put("app/page.tsx", 'export default function Home() { return fetch("/api/live/sys") }\n')
  put("hooks/useRealPhoneSuite.ts", 'export const battery = () => fetch("/api/adb/x/battery")\n')
  put("app/vault/obsidian/page.tsx", 'export default function V() { return fetch("/api/live/vault") }\n')
  put("lib/status/simulated-routes.ts", 'export const SIMULATED_ROUTES: Record<string, string> = {\n  "/file-browser": "static catalog",\n}\n')
  put("scripts/truth-lens/engagement.py", 'import os\ndef strict():\n    return os.environ.get("TRUTH_LENS_GLYPH_ATTEST", "").strip().lower() not in ("0", "false", "no", "off")\n')
  return dir
}

function writeBaseline(dir: string) {
  const base = tw.buildBaseline(dir, "fixture")
  fs.mkdirSync(path.join(dir, "docs/progress"), { recursive: true })
  fs.writeFileSync(path.join(dir, "docs/progress/INTEGRITY_BASELINE.json"), JSON.stringify(base, null, 2))
  return base
}

describe("current repo", () => {
  it("passes Rule A against the committed baseline and Rule B with zero matches", () => {
    const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/progress/INTEGRITY_BASELINE.json"), "utf8"))
    expect(Object.keys(baseline.files).length).toBeGreaterThanOrEqual(40)
    for (const must of ["app/page.tsx", "hooks/useRealPhoneSuite.ts", "app/intel/signals/_views/sigint.tsx", "app/dev/tests/_views/autonomy.tsx", "components/terminal/network-map.tsx", "components/CommandHub/PhoneSuite.tsx", "app/api/adb/logcat/route.ts", "app/vault/obsidian/page.tsx", "lib/status/simulated-routes.ts", "components/truth-lens/shared.tsx", "scripts/offsec-lab/sentinel.py", "scripts/truth-lens/engagement.py", "lib/offsec/android-lab/adb.ts"]) {
      expect(baseline.files[must], must).toMatch(/^[0-9a-f]{64}$/)
    }
    expect(tw.ruleA(ROOT, baseline)).toEqual([])
    expect(tw.ruleB(ROOT)).toEqual([])
  })
})

describe("Rule A — hash integrity", () => {
  it("flags a silently modified pinned file with expected vs actual SHA-256", () => {
    const dir = fixture()
    const base = writeBaseline(dir)
    expect(tw.ruleA(dir, base)).toEqual([])
    fs.appendFileSync(path.join(dir, "hooks/useRealPhoneSuite.ts"), "// quietly changed\n")
    const v = tw.ruleA(dir, base)
    expect(v).toHaveLength(1)
    expect(v[0]).toMatchObject({ rule: "A:hash-integrity", file: "hooks/useRealPhoneSuite.ts", expected_sha256: base.files["hooks/useRealPhoneSuite.ts"] })
    expect(v[0].actual_sha256).not.toBe(v[0].expected_sha256)
  })
  it("flags a deleted pinned file and a new pinned file missing from the baseline", () => {
    const dir = fixture()
    const base = writeBaseline(dir)
    fs.rmSync(path.join(dir, "app/page.tsx"))
    fs.mkdirSync(path.join(dir, "app/api/adb/install"), { recursive: true })
    fs.writeFileSync(path.join(dir, "app/api/adb/install/route.ts"), "export {}\n")
    const v = tw.ruleA(dir, base)
    expect(v.map((x: { file: string; detail: string }) => `${x.file}|${x.detail}`).sort()).toEqual([
      "app/api/adb/install/route.ts|file matches the pin list but is not in the baseline",
      "app/page.tsx|pinned file is missing",
    ])
  })
})

describe("Rule B — anti-mock / anti-regression scan", () => {
  it("is clean on the fixture", () => {
    expect(tw.ruleB(fixture())).toEqual([])
  })
  it("catches the historical mock strings, fabricated randoms, stale banners and glyph flips", () => {
    const dir = fixture()
    fs.writeFileSync(path.join(dir, "app/vault/obsidian/page.tsx"), 'const notes = ["x"] ; const label = "Mock vault data"\n')
    fs.mkdirSync(path.join(dir, "lib/telemetry"), { recursive: true })
    fs.writeFileSync(path.join(dir, "lib/telemetry/battery.ts"), "export const level = 75 + Math.floor(Math.random() * 20)\n")
    fs.writeFileSync(path.join(dir, "lib/status/simulated-routes.ts"), 'export const SIMULATED_ROUTES: Record<string, string> = {\n  "/intel/signals?tab=sigint": "Signal logs are simulated.",\n}\n')
    fs.mkdirSync(path.join(dir, "lib/truth-lens"), { recursive: true })
    fs.writeFileSync(path.join(dir, "lib/truth-lens/env.ts"), 'process.env.TRUTH_LENS_GLYPH_ATTEST = "0"\n')
    fs.writeFileSync(path.join(dir, ".env.example"), "TRUTH_LENS_GLYPH_ATTEST=0\n")
    const rules = tw.ruleB(dir).map((x: { rule: string; file: string }) => `${x.rule}|${x.file}`).sort()
    expect(rules).toEqual([
      "B:banned-mock|app/vault/obsidian/page.tsx",
      "B:default-off-flip|.env.example",
      "B:default-off-flip|lib/truth-lens/env.ts",
      "B:fabricated-random|lib/telemetry/battery.ts",
      "B:stale-simulated-route|lib/status/simulated-routes.ts",
    ])
  })
  it("ignores comments, ID randoms, unit tests and the quarantine", () => {
    const dir = fixture()
    fs.mkdirSync(path.join(dir, "lib/phone"), { recursive: true })
    fs.writeFileSync(path.join(dir, "lib/phone/ids.ts"), "// Mock vault data was removed\nconst sessionId = Math.random().toString(36)\n")
    fs.mkdirSync(path.join(dir, "legacy/quarantine/lib"), { recursive: true })
    fs.writeFileSync(path.join(dir, "legacy/quarantine/lib/battery.ts"), "Math.random()\n")
    fs.mkdirSync(path.join(dir, "scripts/truth-lens"), { recursive: true })
    fs.writeFileSync(path.join(dir, "scripts/truth-lens/test_gate.py"), 'os.environ["TRUTH_LENS_GLYPH_ATTEST"] = "0"\n')
    expect(tw.ruleB(dir)).toEqual([])
  })
})

describe("Rule C — tamper-evident evidence log", () => {
  it("chains entries (prev_hash → entry_hash), records git attribution + diff, and detects edits", () => {
    const dir = fixture()
    execFileSync("git", ["init", "-q"], { cwd: dir })
    execFileSync("git", ["-c", "user.name=Fixture Author", "-c", "user.email=fixture@example.invalid", "add", "-A"], { cwd: dir })
    execFileSync("git", ["-c", "user.name=Fixture Author", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"], { cwd: dir })
    const base = writeBaseline(dir)
    fs.appendFileSync(path.join(dir, "app/page.tsx"), "const cpu = Math.random() * 100 // Simulate real-time updates\n")
    const log = path.join(dir, "logs/integrity-tripwire.jsonl")
    const v = [...tw.ruleA(dir, base), ...tw.ruleB(dir)]
    expect(v.length).toBeGreaterThanOrEqual(2)
    const written = tw.appendEvidence(dir, log, v, new Date("2026-11-24T06:30:00Z"))
    expect(written[0].prev_hash).toBe("GENESIS")
    expect(written[1].prev_hash).toBe(written[0].entry_hash)
    expect(written[0].ts_et).toBe("2026-11-24 01:30:00 ET (UTC-05:00)")
    const a = written.find((w: { rule: string }) => w.rule === "A:hash-integrity")
    expect(a.git.head.author).toBe("Fixture Author <fixture@example.invalid>")
    expect(a.git.head.sha).toMatch(/^[0-9a-f]{40}$/)
    expect(a.diff).toContain("+const cpu = Math.random()")
    expect(tw.verifyLog(log)).toMatchObject({ ok: true, entries: written.length })
    // A second run continues the same chain.
    tw.appendEvidence(dir, log, [v[0]])
    expect(tw.verifyLog(log).ok).toBe(true)
    // Editing any recorded field breaks the chain at that line.
    const lines = fs.readFileSync(log, "utf8").trim().split("\n")
    const e = JSON.parse(lines[0])
    e.detail = "nothing to see here"
    lines[0] = JSON.stringify(e)
    fs.writeFileSync(log, lines.join("\n") + "\n")
    expect(tw.verifyLog(log)).toMatchObject({ ok: false, brokenAt: 1 })
  })

  it("CLI: exits non-zero and writes evidence on tamper; never reverts the file; re-pin makes it pass", () => {
    const dir = fixture()
    writeBaseline(dir)
    const ok = spawnSync(process.execPath, [SCRIPT, "--root", dir], { encoding: "utf8" })
    expect(ok.status).toBe(0)
    const target = path.join(dir, "app/vault/obsidian/page.tsx")
    fs.writeFileSync(target, '// x\nconst label = "Mock vault data"\n')
    const bad = spawnSync(process.execPath, [SCRIPT, "--root", dir], { encoding: "utf8" })
    expect(bad.status).toBe(1)
    expect(bad.stdout).toContain("ANTI-MOCK TRIPWIRE")
    expect(fs.readFileSync(target, "utf8")).toContain("Mock vault data") // evidence preserved, nothing reverted
    expect(fs.readFileSync(path.join(dir, "logs/integrity-tripwire.jsonl"), "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(2)
    // Re-pin is refused while a banned mock is present.
    expect(spawnSync(process.execPath, [SCRIPT, "--root", dir, "--update-baseline", "--reason", "x"], { encoding: "utf8" }).status).toBe(1)
    fs.writeFileSync(target, 'export default function V() { return fetch("/api/live/vault") }\n// authorized edit\n')
    expect(spawnSync(process.execPath, [SCRIPT, "--root", dir], { encoding: "utf8" }).status).toBe(1)
    expect(spawnSync(process.execPath, [SCRIPT, "--root", dir, "--update-baseline", "--reason", "authorized"], { encoding: "utf8" }).status).toBe(0)
    expect(spawnSync(process.execPath, [SCRIPT, "--root", dir], { encoding: "utf8" }).status).toBe(0)
    expect(spawnSync(process.execPath, [SCRIPT, "--root", dir, "--verify-log"], { encoding: "utf8" }).status).toBe(0)
  })
})

describe("wiring", () => {
  it("npm script, CI step and gitignored evidence log", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"))
    expect(pkg.scripts["verify:integrity"]).toBe("node scripts/integrity/anti-mock-tripwire.mjs")
    const ci = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8")
    expect(ci).toContain("npm run verify:integrity")
    expect(ci).toContain("logs/integrity-tripwire.jsonl")
    const gi = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8")
    expect(gi).toMatch(/^\/logs\/$/m)
  })
})
