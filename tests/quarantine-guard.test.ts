/**
 * Guard for legacy/quarantine/: unreachable files that contained fake values were moved
 * there (paths preserved) instead of being deleted (add-only). Nothing outside the
 * quarantine may import them, tsc must exclude them, every moved file must be listed in
 * docs/progress/MOCK_INVENTORY.md, and fake randoms must not come back anywhere else.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"

const ROOT = process.cwd()
const Q = "legacy/quarantine"
const SKIP = new Set(["node_modules", ".next", ".git", "local-data", "test-results", "playwright-report", "legacy", "_quarantine"])
const SRC = /\.(ts|tsx|js|jsx|mjs)$/

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const rel = dir ? path.join(dir, e.name) : e.name
    if (e.isDirectory()) walk(rel, out)
    else if (SRC.test(e.name)) out.push(rel)
  }
  return out
}

function walkQ(dir = Q, out: string[] = []): string[] {
  const abs = path.join(ROOT, dir)
  if (!fs.existsSync(abs)) return out
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, e.name)
    if (e.isDirectory()) walkQ(rel, out)
    else if (SRC.test(e.name)) out.push(rel)
  }
  return out
}

const quarantined = walkQ()
const live = walk("")
// Original paths of quarantined files (what an import would have pointed at before the move).
const originals = new Set(quarantined.map((f) => f.slice(Q.length + 1).replace(SRC, "")))

const IMPORT = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]/gm

function resolveSpec(from: string, spec: string): string | null {
  if (spec.startsWith("@/")) return path.normalize(spec.slice(2))
  if (spec.startsWith(".")) return path.normalize(path.join(path.dirname(from), spec))
  return null
}

// Math.random outside IDs/nonces is only allowed where randomness IS the feature.
const ID_USE = /toString\(36\)|\bid\b|Id\b|ID|nonce|uuid|jitter|backoff|key:|sessionId|requestId|slice\(2|substr\(2|substring\(2/i
const RANDOM_BY_DESIGN: Record<string, string> = {
  "app/dev/terminal/_views/terminal.tsx": "typewriter delay (cosmetic)",
  "components/aurora/glitch-text.tsx": "visual glitch effect (AURORA BLACK design component)",
  "components/black-aurora/glitch-text.tsx": "visual glitch effect",
  "components/tech-id-card.tsx": "decorative QR-like pattern",
  "lib/audio.ts": "which spoken acknowledgement phrase",
  "lib/brain-hemisphere/pulseMath.ts": "noise generators; rng injectable",
  "lib/consciousness/frequency-hopper.ts": "random hop order is the hopping feature",
  "lib/SelfHealingVault.ts": "proposal id suffix",
  "server/caller-bridge/smoke.mjs": "random free port for a smoke run",
}

describe("legacy/quarantine guard", () => {
  it("quarantine exists and is non-empty", () => {
    expect(quarantined.length).toBeGreaterThan(90)
  })

  it("tsconfig excludes legacy/quarantine", () => {
    const ts = JSON.parse(fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8"))
    expect(ts.exclude).toContain(Q)
  })

  it("no live source (app/, components/, lib/, tests/, …) imports from the quarantine", () => {
    const offenders: string[] = []
    for (const f of live) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8")
      for (const m of src.matchAll(IMPORT)) {
        const spec = m[1] || m[2] || m[3] || m[4]
        if (!spec) continue
        if (spec.includes("legacy/quarantine")) {
          offenders.push(`${f} -> ${spec}`)
          continue
        }
        const r = resolveSpec(f, spec)
        if (r && originals.has(r.replace(SRC, "")) && !fs.existsSync(path.join(ROOT, r)) && !fs.existsSync(path.join(ROOT, `${r}.ts`)) && !fs.existsSync(path.join(ROOT, `${r}.tsx`))) {
          offenders.push(`${f} -> ${spec} (quarantined path)`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it("every quarantined file is listed in MOCK_INVENTORY.md", () => {
    const inv = fs.readFileSync(path.join(ROOT, "docs/progress/MOCK_INVENTORY.md"), "utf8")
    const missing = quarantined.filter((f) => !inv.includes(`\`${f}\``))
    expect(missing).toEqual([])
  })

  it("no fake randoms outside the quarantine (IDs or by-design randomness only)", () => {
    const offenders: string[] = []
    for (const f of live) {
      if (f.startsWith("tests/") || RANDOM_BY_DESIGN[f]) continue
      fs.readFileSync(path.join(ROOT, f), "utf8")
        .split("\n")
        .forEach((l, i) => {
          const t = l.trim()
          if (t.startsWith("//") || t.startsWith("*")) return
          if (l.includes("Math.random") && !ID_USE.test(l)) offenders.push(`${f}:${i + 1}: ${t.slice(0, 100)}`)
        })
    }
    expect(offenders).toEqual([])
  })
})
