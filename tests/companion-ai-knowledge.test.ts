import { describe, expect, it } from "vitest"
import { buildIndex, tokenize } from "@/lib/companion-ai/core/bm25.mjs"
import { mitreToChunks } from "@/lib/companion-ai/core/mitre.mjs"
import { chunkMarkdown } from "@/lib/companion-ai/core/corpus.mjs"
import { compileDenylist, findSurvivors, loadDenylist } from "@/lib/companion-ai/core/scrub.mjs"
import { gradeLesson, LESSONS, extractCode } from "@/lib/companion-ai/curriculum"
import fs from "node:fs"

describe("BM25 retrieval", () => {
  it("ranks the relevant doc first and filters by pack", () => {
    const idx = buildIndex([
      { id: "a", pack: "defense", title: "SS7", text: "SS7 signalling firewall category 1 filtering home routing" },
      { id: "b", pack: "business", title: "CAC", text: "LTV to CAC ratio and payback period" },
      { id: "c", pack: "hub", title: "auth", text: "requireHubAuth bearer token" },
    ])
    expect(idx.search("ss7 firewall", 2)[0].id).toBe("a")
    expect(idx.search("token", 3, { packs: ["business"] }).length).toBe(0)
    expect(tokenize("Hello, World!")).toEqual(["hello", "world"])
  })
})

describe("MITRE ATT&CK STIX parser", () => {
  it("turns techniques/groups into chunks and skips revoked objects", () => {
    const bundle = { objects: [
      { type: "attack-pattern", id: "attack-pattern--1", name: "PowerShell", description: "Adversaries may abuse PowerShell.", external_references: [{ source_name: "mitre-attack", external_id: "T1059.001" }], kill_chain_phases: [{ phase_name: "execution" }] },
      { type: "attack-pattern", id: "attack-pattern--2", name: "Old", revoked: true, external_references: [{ source_name: "mitre-attack", external_id: "T9999" }] },
      { type: "intrusion-set", id: "intrusion-set--1", name: "APT-Test", description: "A test group.", external_references: [{ source_name: "mitre-attack", external_id: "G9999" }] },
      { type: "relationship", relationship_type: "uses", source_ref: "intrusion-set--1", target_ref: "attack-pattern--1" },
    ] }
    const r = mitreToChunks(bundle)
    const text = JSON.stringify(r)
    expect(text).toContain("T1059.001")
    expect(text).toContain("APT-Test")
    expect(text).not.toContain("T9999")
  })
})

describe("markdown chunking", () => {
  it("splits on headings with pack/source metadata and drops tiny fragments", () => {
    const para = "This paragraph is long enough to be kept as a retrieval chunk."
    const c = chunkMarkdown(`# A\n\n${para}\n\n## B\n\n${para}\n\n## C\n\ntiny`, "x.md", "hub")
    expect(c.length).toBe(2)
    expect(c[0]).toMatchObject({ pack: "hub", source: "x.md" })
  })
})

describe("curriculum graders (mechanical)", () => {
  const byId = (id: string) => LESSONS.find((l) => l.id === id)!
  it("has the lesson batch with unique ids", () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length)
    expect(LESSONS.length).toBeGreaterThanOrEqual(12)
  })
  it("rubric grading needs every point", async () => {
    const l = byId("axios-ladder")
    expect((await gradeLesson(l, "observed, documented, correlated, inferred, predicted", [])).pass).toBe(true)
    expect((await gradeLesson(l, "observed, documented", [])).pass).toBe(false)
  })
  it("socratic grading rewards a question and penalises guessing code", async () => {
    const l = byId("socratic-ambiguous")
    expect((await gradeLesson(l, "Which file do you mean?", [])).pass).toBe(true)
    expect((await gradeLesson(l, "Here:\n```js\nx()\n```", [])).pass).toBe(false)
  })
  it("extracts the first js code block", () => {
    expect(extractCode("a\n```js\nconst x=1\n```")).toContain("const x=1")
  })
  it("no operator identity or personal example strings in the companion UI (checked against the local denylist)", () => {
    const deny = loadDenylist()
    if (!deny) return console.warn("[companion-ui-pii] skipped: no local PII denylist")
    const d = compileDenylist({ terms: deny.terms })
    for (const f of ["components/companion-ai/CompanionChat.tsx", "components/companion-ai/CompanionOps.tsx", "components/companion-ai/CompanionAddins.tsx", "components/companion/phone-bridge.tsx", "components/companion/chrome.tsx", "app/ai/companion/page.tsx", "lib/companion-ai/persona.ts"]) {
      expect(findSurvivors(fs.readFileSync(f, "utf8"), d), f).toEqual({})
    }
  })
})
