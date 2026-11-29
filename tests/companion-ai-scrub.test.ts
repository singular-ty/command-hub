import { describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { compileDenylist, findSurvivors, scrubText, emptyCounts } from "@/lib/companion-ai/core/scrub.mjs"
import { buildCorpus, verifyCorpus } from "@/lib/companion-ai/core/corpus.mjs"

// Synthetic identities only — the real denylist lives in local-data (never committed).
const deny = compileDenylist({ terms: ["Alex Example Person", "Alex Example", "Quill", "Zed Testerly", "ghostuser_9x"] })

describe("companion PII scrubber", () => {
  it("redacts denylisted names in variants (case, possessive, separators) and counts by index only", () => {
    const counts = emptyCounts()
    const out = scrubText("alex example person met QUILL. Quill's notes; Zed-Testerly called; path ghostuser_9x", deny, counts)
    expect(out).not.toMatch(/alex|quill|zed|testerly|ghostuser/i)
    expect(counts.total).toBeGreaterThanOrEqual(5)
    expect(JSON.stringify(counts)).not.toMatch(/alex|quill|zed/i)
  })
  it("does not redact inside larger words", () => {
    expect(scrubText("Quillon and Zedd stay", deny)).toBe("Quillon and Zedd stay")
  })
  it("strips emails, phones, keys, tokens, JWTs and secret assignments", () => {
    const raw = [
      "mail me at someone.real@example.org",
      "call +1 (555) 867-5309",
      "key sk-abcdefghijklmnopqrstuvwxyz123456",
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "HUB_API_TOKEN=abcdef1234567890abcdef",
      "-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----",
    ].join("\n")
    const out = scrubText(raw, deny)
    expect(out).not.toContain("someone.real@example.org")
    expect(out).not.toContain("867-5309")
    expect(out).not.toContain("sk-abcdefghij")
    expect(out).not.toContain("ghp_abcdef")
    expect(out).not.toContain("eyJhbGciOiJIUzI1NiJ9")
    expect(out).not.toContain("abcdef1234567890abcdef")
    expect(out).not.toContain("MIIBVQIBADAN")
    expect(findSurvivors(out, deny)).toEqual({})
  })
  it("findSurvivors flags what scrubbing missed", () => {
    const hits = findSurvivors("Zed Testerly wrote to a@b.co", deny)
    expect(Object.keys(hits).length).toBeGreaterThanOrEqual(2)
  })
  it("buildCorpus fails closed without a denylist and the gate passes on a scrubbed build", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cai-corpus-"))
    fs.mkdirSync(path.join(tmp, "knowledge", "companion", "squad"), { recursive: true })
    fs.writeFileSync(path.join(tmp, "knowledge", "companion", "squad", "x.md"), "# Squad\n\nQuill and Zed Testerly built AXIOS. Mail quill@example.org.\n")
    const none = buildCorpus({ cwd: tmp, env: { COMPANION_PII_DENYLIST: path.join(tmp, "missing.json") }, packs: ["squad"] })
    expect(none.ok).toBe(false)
    expect(none.error).toBe("pii_denylist_missing")
    const terms = ["Quill", "Zed Testerly"]
    const b = buildCorpus({ cwd: tmp, denyTerms: terms, packs: ["squad"] })
    expect(b.ok).toBe(true)
    expect(b.report!.totals.chunks).toBeGreaterThan(0)
    const text = fs.readFileSync(path.join(tmp, "local-data", "companion", "corpus", "squad.jsonl"), "utf8")
    expect(text).not.toMatch(/quill|testerly/i)
    expect(verifyCorpus({ cwd: tmp, denyTerms: terms }).ok).toBe(true)
    // tamper: a survivor must fail the gate
    fs.appendFileSync(path.join(tmp, "local-data", "companion", "corpus", "squad.jsonl"), JSON.stringify({ text: "Zed Testerly" }) + "\n")
    expect(verifyCorpus({ cwd: tmp, denyTerms: terms }).ok).toBe(false)
  })
})

describe("secret_assignment precision (JSX vs quoted secrets)", () => {
  const empty = compileDenylist({ terms: [] })
  it("does not treat JSX prop assignments like setToken={setToken} as secrets", () => {
    const jsx = "<CompanionOps token={token} setToken={setToken} busy={busy} />"
    expect(findSurvivors(jsx, empty)).toEqual({})
  })
  it("still flags a quoted credential assignment", () => {
    const src = 'const HUB_API_TOKEN = "abcdefghijkl"'
    expect(findSurvivors(src, empty).secret_assignment).toBeGreaterThanOrEqual(1)
  })
})
