/**
 * Guard: changes to global design tokens in app/globals.css require explicit review.
 *
 * If this test fails, a --ghost-*, --gl-*, or default --hub-accent* declaration
 * changed. Do not update the expected digest just to make the suite green —
 * get a design / operator review first, then update the digest in the same PR
 * and say why the palette changed.
 *
 * Does not re-pin docs/progress/INTEGRITY_BASELINE.json (Heimdall hash integrity).
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(__dirname, "..")
const GLOBALS = path.join(ROOT, "app/globals.css")

/** Approved digest of the canonical token declarations (GB-76 + porcelain + light ghost remaps). */
export const APPROVED_DESIGN_TOKEN_SHA256 =
  "3fec80cfd2277c3da213cdcb266e7ef4b2a50ecb88460099972e78bd6b54e98a"

const TOKEN_RE =
  /--(?:ghost-[a-z0-9-]+|gl-(?:porcelain|porcelain-elevated|porcelain-soft|ink|ink-muted|border|scrim)|hub-accent|hub-accent-soft|hub-accent-glow|hub-accent-border)\s*:\s*[^;]+;/g

export function extractDesignTokens(css: string): string[] {
  const hits = css.match(TOKEN_RE) ?? []
  // Keep first occurrence of each property in file order (dark :root / defaults first, then light remaps).
  const seen = new Map<string, number>()
  const out: string[] = []
  for (const raw of hits) {
    const normalized = raw.replace(/\s+/g, " ").trim()
    const name = normalized.split(":")[0]!.trim()
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    // Record first (dark/default) and second (light remap) if present.
    out.push(`${name}#${n}=${normalized}`)
  }
  return out
}

export function digestTokens(tokens: string[]): string {
  return createHash("sha256").update(tokens.join("\n") + "\n").digest("hex")
}

describe("global design tokens", () => {
  it("flags changes to --ghost-*, --gl-*, and default --hub-accent* for explicit review", () => {
    const css = fs.readFileSync(GLOBALS, "utf8")
    const tokens = extractDesignTokens(css)
    expect(tokens.length, "token extractor found no declarations — check TOKEN_RE").toBeGreaterThan(10)
    const digest = digestTokens(tokens)
    if (digest !== APPROVED_DESIGN_TOKEN_SHA256) {
      const preview = tokens.join("\n")
      expect.fail(
        [
          "Global design tokens in app/globals.css changed and need explicit review.",
          "Do not update APPROVED_DESIGN_TOKEN_SHA256 just to silence this test.",
          `expected: ${APPROVED_DESIGN_TOKEN_SHA256}`,
          `actual:   ${digest}`,
          "",
          "Extracted declarations:",
          preview,
        ].join("\n"),
      )
    }
  })

  it("does not allow companion.css to define a private hex palette", () => {
    const css = fs.readFileSync(path.join(ROOT, "components/companion-ai/companion.css"), "utf8")
    expect(css).not.toMatch(/--cai-(?:bg|ink|accent|accent-2|panel)\s*:\s*#/)
    expect(css).not.toMatch(/#8fd3c7|#a78bfa|#05070a/)
    expect(css).toMatch(/--cai-bg:\s*var\(--ghost-bg\)/)
    expect(css).toMatch(/--cai-accent:\s*var\(--ghost-accent\)/)
  })

  it("routes companion, docs, and echonexus through HubModuleShell", () => {
    const files = [
      "app/ai/companion/page.tsx",
      "app/docs/[[...slug]]/page.tsx",
      "app/ai/echonexus/page.tsx",
    ]
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8")
      expect(src, f).toMatch(/HubModuleShell/)
      expect(src, f).toMatch(/@\/components\/layout\/hub-module-shell/)
    }
  })
})
