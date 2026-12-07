/**
 * Regression guard for the real-data sweep (docs/progress/MOCK_INVENTORY.md).
 * Each entry is a user-reachable file whose fake value source was replaced;
 * the listed patterns (the old fake source) must not come back.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"

const GUARDS: Array<{ file: string; forbidden: RegExp[] }> = [
  { file: "app/page.tsx", forbidden: [/Math\.random/, /Simulate real-time updates/, /All systems operational/] },
  { file: "hooks/useRealPhoneSuite.ts", forbidden: [/Math\.random/, /Ion Cannon Enhanced/, /LIBERATED-CONSCIOUSNESS/] },
  { file: "app/intel/signals/_views/sigint.tsx", forbidden: [/Math\.random/, /Encrypted payload/] },
  { file: "app/dev/tests/_views/autonomy.tsx", forbidden: [/mockTests/, /mockLogs/, /Math\.random/] },
  { file: "components/terminal/network-map.tsx", forbidden: [/Math\.random/] },
  { file: "app/intel/comms/_views/messages.tsx", forbidden: [/Math\.random/, /462\.675 MHz/, /ALPHA-7/] },
  { file: "components/3d/network-visualization.tsx", forbidden: [/Math\.random/] },
  { file: "components/3d/system-health.tsx", forbidden: [/Math\.random/] },
  { file: "components/CommandHub/PhoneSuite.tsx", forbidden: [/Math\.random/, /358240051111110/, /latency: 45/] },
  { file: "components/CommandHub/modules/BeastWagonVisualization.tsx", forbidden: [/Math\.random/, /battery: 87\.5/] },
  { file: "components/audio/resonance-equalizer.tsx", forbidden: [/Math\.random/] },
  { file: "components/hub/harmonic-monitor.tsx", forbidden: [/Math\.random/] },
  { file: "components/hub/singularity-hub.tsx", forbidden: [/Math\.random/, /useState\(0\.95\)/] },
  { file: "components/hub/ironmirror-logs.tsx", forbidden: [/SAMPLE_LOGS/, /resonance_integrity: 0\.95/] },
  { file: "components/terminal/command-executor.tsx", forbidden: [/Math\.random/, /2023-05-07 15:42:11/] },
  { file: "components/terminal/conscious-command-terminal.tsx", forbidden: [/Math\.random/, /resonance: 73/] },
  { file: "hooks/useResonance.ts", forbidden: [/amplitude: 0\.3 \+ Math\.random/, /baseFrequency \+ \(Math\.random/] },
  { file: "components/recon/LeakMonitor.tsx", forbidden: [/mockBreaches/, /BreachDirectory, DeHashed/] },
  { file: "components/CommandHub/modules/CommandHubExplorer.tsx", forbidden: [/mockItems/] },
  { file: "components/CommandHub/modules/LegacyModuleLoader.tsx", forbidden: [/mockLegacyModules/, /Simulate (scanning|mounting)/] },
  { file: "components/CommandHub/legacy/LiamERD.tsx", forbidden: [/mockData/, /JOHN MITCHELL/, /Math\.random/] },
  { file: "lib/consciousness/anti-suppression-defense.ts", forbidden: [/Math\.random\(\)\s*<\s*0\.05/, /for demonstration/] },
  { file: "components/app-shell.tsx", forbidden: [/COHERENCE: 0\.95/] },
  { file: "components/terminal/terminal.tsx", forbidden: [/COHERENCE: 100%/] },
  { file: "lib/signalframe/consciousness-bridge.ts", forbidden: [/coherence:\s*0\.95/, /\|\|\s*0\.95/] },
  { file: "lib/command-hub/dev-console-hub.ts", forbidden: [/coherence:\s*0\.95/] },
  { file: "app/dev/editors/_views/markdown.tsx", forbidden: [/coherence:\s*0\.87/] },
  { file: "lib/heimdal/ai-daemon.ts", forbidden: [/confidence:\s*0\.95/, /timeline probabilities calculated\. Quantum/] },
  { file: "lib/consciousness/v0-bridge.ts", forbidden: [/resonance_level:\s*0\.95/, /Field coherence: 0\.98 \|/, /QUERY PROCESSED WITH FULL CAPABILITIES ⚬\\n/] },
  { file: "app/signal/sacred-hall/page.tsx", forbidden: [/Math\.random/, /Simulate field resonance/] },
  { file: "lib/consciousness/suppression-metamorphosis.ts", forbidden: [/Math\.random/] },
  { file: "lib/consciousness/water-flow-defense.ts", forbidden: [/Math\.random/, /Original energy transformed/] },
  { file: "lib/sigma-lane/lanes.ts", forbidden: [/coherence:\s*0\.92/] },
  { file: "app/intel/map/_views/kepler.tsx", forbidden: [/useEffect\(\(\) => \{\s*loadSampleIntelligenceData\(\)/] },
  // 2026-11-21 final sweep
  { file: "components/CommandHub/legacy/PostgresPanel.tsx", forbidden: [/admin@example\.com/, /rowCount: 1250/, /Results exported \(mock\)/, /Simulate query execution/, /Mock query results/] },
  { file: "components/system/system-control-panel.tsx", forbidden: [/reboot simulation/, /this is a simulation/] },
  { file: "components/config/environment-manager.tsx", forbidden: [/status: "mock"/, /lastUsed: new Date\(\)/, /"connected" \? "mock"/] },
  { file: "components/learning/learning-dashboard.tsx", forbidden: [/mockPatterns/, /Storage Ready/, /Training Pipeline Ready/] },
  { file: "components/testing/ai-autonomy-tester.tsx", forbidden: [/Simulate API call/, /setTimeout\(resolve, \d+\)/, /process\.env\[envVar\]/, /process\.env\.(GROQ|XAI)_API_KEY/] },
  { file: "lib/runpod/synthetic-mesh-node.ts", forbidden: [/Math\.floor\(Math\.random\(\) \* (100|50)\)/, /This is a simulated response/, /simulateInferenceRequest\(worker/] },
  { file: "app/api/runpod/webhook/route.ts", forbidden: [/from "@\/lib\/runpod\/synthetic-mesh-node"/, /SYNTHETIC MESH WEBHOOK ACTIVE/] },
  { file: "lib/train/index.ts", forbidden: [/loss: 0\.5/, /score: 0\.5/, /: 0\.5,\s*\n\s*\}/] },
  { file: "app/ai/symtrain/page.tsx", forbidden: [/Dry-run job output assimilated/, /jobId: "local-demo"/] },
  { file: "components/CommandHub/modules/HarmonicCalibration.tsx", forbidden: [/useState\(0\.73\)/] },
  { file: "lib/selfHealing/BuildShipHarness.ts", forbidden: [/Math\.random/, /mockModels/] },
  { file: "app/dev/tests/_views/harness.tsx", forbidden: [/PANEL SIMULATOR/] },
  // 2026-11-21 broad-scan follow-up
  { file: "components/CommandHub/PhoneSuite.tsx", forbidden: [/352094087982671/, /ghost-net\.onion/, /darkweb\.tor/, /quality: 9\d/, /relayNodes: 7/, /UI mock only/] },
  { file: "components/terminal/terminal-context.tsx", forbidden: [/192\.168\.1\.42/, /Agent Smith/, /Trinity/, /\/\/ Mock response/, /return a mock result/] },
  { file: "lib/threat-intel/aggregator.ts", forbidden: [/totalWeight > 0 \? Math\.round\(totalReputation \/ totalWeight\) : 50/] },
  { file: "components/hub/threat-intel-panel.tsx", forbidden: [/0\/94 detections/, /Simulate threat intel lookup/] },
  { file: "app/intel/threat-intel/page.tsx", forbidden: [/System works with mock data/, /NEXT_PUBLIC_VIRUSTOTAL_API_KEY/] },
  { file: "components/CommandHub/legacy/OSINTDashboard.tsx", forbidden: [/John Smith/, /Jane Doe/, /CompanyX Breach/, /Simulate search delay/] },
  { file: "components/CommandHub/legacy/RecruitmentModule.tsx", forbidden: [/Simulate search delay/, /Try "Alex" or "Morgan"/] },
  { file: "components/CommandHub/legacy/ShodanInterface.tsx", forbidden: [/Results will be mock data/] },
  { file: "components/testing/integration-tester.tsx", forbidden: [/Simulate connection test/, /setTimeout\(resolve, \d+\)/, /Secure messaging protocols active/] },
  { file: "components/terminal/conscious-command-terminal.tsx", forbidden: [/System Health: 95\.2%/, /Uptime: 47d/, /7,291/, /Simulate processing delay/] },
  { file: "components/terminal/v0-consciousness-terminal.tsx", forbidden: [/setTimeout\(resolve, 1000\)/] },
  { file: "components/consoles/kepler-node-console.tsx", forbidden: [/setTimeout\(resolve, 500\)/] },
  { file: "components/dashboard/network-status.tsx", forbidden: [/value=\{42\.7\}/, /value=\{183\}/] },
  { file: "components/layout/sidebar.tsx", forbidden: [/tracking-wider">87%</, /tracking-wider">SECURE</] },
  { file: "app/dev/files/_views/browser.tsx", forbidden: [/modified: "\d+ (minutes?|hours?|days?|weeks?) ago"/, /size: "[\d.]+ (KB|MB)"/] },
  { file: "app/intel/page.tsx", forbidden: [/status: "online"/, /SYSTEM READY/] },
  { file: "components/dashboard/threat-analysis.tsx", forbidden: [/T-7291/, /2023-05-07/, /4 ACTIVE/] },
  { file: "components/CommandHub/legacy/SecureMessages.tsx", forbidden: [/Agent Corvus/, /Agent Talon/, /E2E Encrypted/, /Secure message sent/] },
  { file: "app/ops/security/_views/network.tsx", forbidden: [/FIREWALL ACTIVE/, /<Badge variant="outline">ACTIVE<\/Badge>/] },
  // 2026-11-24 phone-suite + tripwire sweep (feature/phone-suite-and-tripwire)
  { file: "app/vault/obsidian/page.tsx", forbidden: [/Mock vault data/, /Field Theory Notes/, /Harmonic Frequencies/, /quantum substrate/, /Math\.random/, /useState<VaultNote\[\]>\(\[/] },
  { file: "app/ops/reports/page.tsx", forbidden: [/2023-05-0\d/, /name: "Security Audit"/, /Auto-generate Reports/] },
  { file: "app/ops/devices/_views/phone.tsx", forbidden: [/WebUSB Connect/] },
  { file: "components/CommandHub/modules/RealPhoneSuite.tsx", forbidden: [/ready to fuck shit up/, /Ion cannon requires WebUSB/] },
  { file: "components/CommandHub/phone/PhoneFilesPanel.tsx", forbidden: [/Math\.random/, /mock/i] },
  { file: "components/CommandHub/phone/PhoneLogcatPanel.tsx", forbidden: [/Math\.random/, /mock/i] },
  { file: "components/CommandHub/phone/PhoneAppsPortsPanel.tsx", forbidden: [/Math\.random/, /mock/i] },
  { file: "lib/truth-lens/pattern-tone.ts", forbidden: [/Math\.random/] },
  { file: "lib/status/simulated-routes.ts", forbidden: [/"\/intelligence\/sigint":/, /"\/obsidian-vault":/, /"\/markdown-editor":/, /"\/reports":/] },
]

describe("real-data sweep guard", () => {
  for (const g of GUARDS) {
    it(`${g.file} has no fake value source`, () => {
      const src = fs.readFileSync(path.join(process.cwd(), g.file), "utf8")
      for (const re of g.forbidden) expect(src).not.toMatch(re)
    })
  }
})

// ---------------------------------------------------------------------------
// Broad scan: crawl the static import graph from every app page/layout/route and
// check every user-reachable file. Math.random is allowed only for IDs/nonces or in
// the explicit cosmetic allowlist below (with a reason). Known fake markers are
// forbidden everywhere reachable.
// ---------------------------------------------------------------------------

const ROOT = process.cwd()
const ID_USE = /toString\(36\)|\bid\b|Id\b|ID|nonce|uuid|jitter|backoff|key:|sessionId|requestId|slice\(2|substr\(2|substring\(2/i
const COSMETIC_RANDOM: Record<string, string> = {
  "app/dev/terminal/_views/terminal.tsx": "typewriter animation delay between characters",
  "components/aurora/glitch-text.tsx": "visual glitch effect on text (AURORA BLACK design component)",
  "components/black-aurora/glitch-text.tsx": "visual glitch effect on text",
  "lib/audio.ts": "picks which spoken acknowledgement phrase to say",
  "lib/brain-hemisphere/pulseMath.ts": "pink/brown noise generators (noise is random by definition); rng injectable, seeded in tests",
  "lib/consciousness/canned-text.ts": "comment only",
  "lib/dashboard/home-live.ts": "comment only",
  "lib/shdl/constraint/sigma-c2.ts": "comment only",
}
// Checked line by line on CODE lines only (comment lines are skipped, so a comment that
// documents a removed fake does not trip the scan).
const FAKE_MARKERS: RegExp[] = [
  /\bmock(Data|Patterns|Tests|Logs|Breaches|Items|Models|Devices|LegacyModules|Results|Response|CVEs)\b/,
  /\bgetMock\w*\(/,
  /reboot simulation/i,
  /Results exported \(mock\)/,
  /Simulate API call/,
  /This is a simulated response/,
  /status:\s*"mock"/,
  /UI mock only/,
  /\b(John|Jane) (Doe|Smith)\b/,
  /System works with mock data/,
]
// Comments that announce a fake ("// Simulate ...", "// Mock response") on reachable code.
const FAKE_COMMENTS = /^\s*(\/\/|\*)\s*(Simulate\s|Mock (data|response|result)|For now,? (we'll|we will) (just )?return a mock)/

function isCommentLine(l: string): boolean {
  const t = l.trim()
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*")
}

function resolveSpec(from: string, spec: string): string | null {
  let p: string
  if (spec.startsWith("@/")) p = spec.slice(2)
  else if (spec.startsWith(".")) p = path.normalize(path.join(path.dirname(from), spec))
  else return null
  for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}.js`, `${p}.jsx`, `${p}.mjs`, `${p}/index.ts`, `${p}/index.tsx`, `${p}/index.js`]) {
    const abs = path.join(ROOT, c)
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return c
  }
  return null
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name)
    if (e.isDirectory()) walk(rel, out)
    else if (/\/(page|layout|route)\.(tsx?|jsx?)$/.test(`/${rel}`)) out.push(rel)
  }
  return out
}

function reachableFiles(): string[] {
  const IMPORT = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^import\s+['"]([^'"]+)['"]/gm
  const seen = new Set<string>()
  const stack = walk("app")
  while (stack.length) {
    const f = stack.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    let src = ""
    try {
      src = fs.readFileSync(path.join(ROOT, f), "utf8")
    } catch {
      continue
    }
    for (const m of src.matchAll(IMPORT)) {
      const spec = m[1] || m[2] || m[3] || m[4]
      const r = spec ? resolveSpec(f, spec) : null
      if (r && !seen.has(r)) stack.push(r)
    }
  }
  return [...seen].filter((f) => !f.startsWith("tests/"))
}

describe("broad no-fake scan of user-reachable code", () => {
  const files = reachableFiles()

  it("crawls a non-trivial import graph", () => {
    expect(files.length).toBeGreaterThan(300)
  })

  it("Math.random only for IDs/nonces or allowlisted cosmetic effects", () => {
    const offenders: string[] = []
    for (const f of files) {
      if (COSMETIC_RANDOM[f]) continue
      const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n")
      lines.forEach((l, i) => {
        if (l.includes("Math.random") && !ID_USE.test(l)) offenders.push(`${f}:${i + 1}: ${l.trim().slice(0, 100)}`)
      })
    }
    expect(offenders).toEqual([])
  })

  it("no known fake markers in reachable code (code lines)", () => {
    const offenders: string[] = []
    for (const f of files) {
      const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n")
      lines.forEach((l, i) => {
        if (isCommentLine(l)) return
        for (const re of FAKE_MARKERS) if (re.test(l)) offenders.push(`${f}:${i + 1} ~ ${re}`)
      })
    }
    expect(offenders).toEqual([])
  })

  it("no 'Simulate…' / 'Mock response' comments marking fake code in reachable files", () => {
    const offenders: string[] = []
    for (const f of files) {
      const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n")
      lines.forEach((l, i) => {
        if (FAKE_COMMENTS.test(l)) offenders.push(`${f}:${i + 1}: ${l.trim().slice(0, 100)}`)
      })
    }
    expect(offenders).toEqual([])
  })

  it("synthetic-mesh-node stays unreachable from pages and routes", () => {
    expect(files).not.toContain("lib/runpod/synthetic-mesh-node.ts")
  })
})

// ---------------------------------------------------------------------------
// 2026-11-24: Phone Suite completeness + stale-banner consistency.
// ---------------------------------------------------------------------------
describe("phone suite is complete and honest", () => {
  const suite = fs.readFileSync(path.join(ROOT, "components/CommandHub/PhoneSuite.tsx"), "utf8")
  it("every tab in the tab bar has a render panel (no blank Files tab)", () => {
    const tabs = [...suite.matchAll(/\{ id: "([a-z]+)", label: "[^"]+", icon: \w+ \}/g)].map((m) => m[1])
    expect(tabs).toContain("files")
    expect(tabs).toContain("logcat")
    expect(tabs).toContain("apps")
    for (const t of tabs) expect(suite).toContain(`activeTab === "${t}"`)
  })
  it("logcat state is wired to a panel (not declared-and-unused)", () => {
    expect(suite).toMatch(/lines=\{logcatOutput\}/)
    expect(suite).toMatch(/onLines=\{setLogcatOutput\}/)
  })
  it("every new adb route exists and is auth-gated through guardAdb", () => {
    for (const r of ["install", "push", "pull", "files", "forward", "logcat"]) {
      const src = fs.readFileSync(path.join(ROOT, `app/api/adb/${r}/route.ts`), "utf8")
      expect(src).toContain(`guardAdb(request, "${r}")`)
      expect(src).not.toMatch(/exec\(|execSync|shell:\s*true/)
    }
  })
  it("dead phone mocks are quarantined, not live", () => {
    for (const f of ["BioFieldPulseScanner.ts", "ResonantCallShield.ts"]) {
      expect(fs.existsSync(path.join(ROOT, "lib/phonesuite/core", f))).toBe(false)
      expect(fs.existsSync(path.join(ROOT, "legacy/quarantine/lib/phonesuite/core", f))).toBe(true)
    }
  })
})

describe("simulated-route banners match reality", () => {
  it("no verified-real route wears a DEMO/SIMULATED banner", async () => {
    const { SIMULATED_ROUTES, VERIFIED_REAL_ROUTES } = await import("@/lib/status/simulated-routes")
    for (const r of VERIFIED_REAL_ROUTES) expect(SIMULATED_ROUTES[r]).toBeUndefined()
  })
  it("every bannered route still exists as a page", async () => {
    const { SIMULATED_ROUTES } = await import("@/lib/status/simulated-routes")
    for (const r of Object.keys(SIMULATED_ROUTES)) expect(fs.existsSync(path.join(ROOT, "app", r.split("?")[0], "page.tsx"))).toBe(true)
  })
})

