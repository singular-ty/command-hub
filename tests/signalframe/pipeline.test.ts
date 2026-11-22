import { describe, it, expect } from "vitest"
import { createHash } from "crypto"
import { readFileSync } from "fs"
import path from "path"
import {
  processContent,
  applyDisplayMode,
  reconcileFrameDisplay,
  filteredProcessors,
  type Processor,
} from "@/lib/signalframe/pipeline"
import { sha256Hex } from "@/lib/signalframe/sha256"
import { normalizeLoadedState } from "@/lib/signalframe/normalize"
import { frameTemplates, createFrameFromTemplate } from "@/lib/frame-templates"

const NOW = () => "2026-11-14T08:00:00.000Z"
const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === "object") {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
const MESSY = "# Title  \r\n\r\n\r\n\r\nSee [docs](https://example.com/docs) and https://a.example/x.\r\n```ts\nconst x = 1   \n"

describe("sha256Hex", () => {
  it("matches node crypto for ascii, unicode, empty and long input", () => {
    for (const s of ["", "abc", "héllo ⟐ 🛡️", "x".repeat(1000), MESSY]) {
      expect(sha256Hex(s)).toBe(createHash("sha256").update(s, "utf8").digest("hex"))
    }
  })
})

describe("RAW mode is source-preserving", () => {
  it("displayContent is byte-identical to rawContent and no processor runs", () => {
    const r = processContent(MESSY, "raw", { now: NOW })
    expect(r.rawContent).toBe(MESSY)
    expect(r.displayContent).toBe(MESSY)
    expect(r.processing).toMatchObject({ mode: "raw", processors: [], errors: [], fallback: false })
  })
  it("preserves the exact original model/tool text including whitespace and control chars", () => {
    const tool = "  {\"ok\":true}\t\n\n\n\u0000trailing   "
    expect(processContent(tool, "raw").displayContent).toBe(tool)
  })
})

describe("FILTERED mode is an explicit deterministic pipeline", () => {
  it("creates a separate displayContent and keeps rawContent exact", () => {
    const r = processContent(MESSY, "filtered", { now: NOW })
    expect(r.rawContent).toBe(MESSY)
    expect(r.displayContent).not.toBe(MESSY)
    expect(r.displayContent).not.toMatch(/\r/)
    expect(r.displayContent).not.toMatch(/\n{3,}/)
    expect((r.displayContent.match(/^```/gm) || []).length % 2).toBe(0) // unclosed fence closed
  })
  it("records processors, versions, timestamp, no errors", () => {
    const r = processContent("hello", "filtered", { now: NOW })
    expect(r.processing.processors).toEqual(["markdown-normalize", "metadata-extract", "citation-attach", "audit"])
    expect(Object.keys(r.processing.processorVersions)).toEqual(r.processing.processors)
    expect(r.processing.processedAt).toBe(NOW())
    expect(r.processing.errors).toEqual([])
  })
  it("is deterministic", () => {
    expect(processContent(MESSY, "filtered", { now: NOW })).toEqual(processContent(MESSY, "filtered", { now: NOW }))
  })
  it("extracts metadata", () => {
    const r = processContent("# H\n\n```py\nprint(1)\n```\nhttps://x.example/a", "filtered", { now: NOW })
    expect(r.processing.extracted).toMatchObject({ headings: 1, codeBlocks: 1, codeLanguages: ["py"], links: ["https://x.example/a"] })
  })
  it("attaches citations only when present", () => {
    const withRefs = processContent("Claim [1].\n\n[1] Spec - https://ref.example/spec\n[2] https://ref.example/two\nAlso [docs](https://d.example)", "filtered")
    expect(withRefs.processing.citations).toEqual([
      { index: 1, url: "https://ref.example/spec", label: "Spec", kind: "reference" },
      { index: 2, url: "https://ref.example/two", label: undefined, kind: "reference" },
      { url: "https://d.example", label: "docs", kind: "link" },
    ])
    expect(processContent("no sources here", "filtered").processing.citations).toEqual([])
  })
  it("audit records sha-256 of raw and display", () => {
    const r = processContent(MESSY, "filtered")
    expect(r.processing.audit?.rawSha256).toBe(sha256Hex(MESSY))
    expect(r.processing.audit?.displaySha256).toBe(sha256Hex(r.displayContent))
  })
})

describe("optional PII masking (off by default)", () => {
  const PII = "mail ops@example.com call 555-867-5309 ssn 123-45-6789 card 4111 1111 1111 1111 id 1234567890123"
  it("is off by default", () => {
    const r = processContent(PII, "filtered")
    expect(r.displayContent).toBe(PII)
    expect(r.processing.processors).not.toContain("pii-mask")
    expect(r.processing.piiMasked).toBe(false)
  })
  it("masks display only when enabled; raw keeps the original", () => {
    const r = processContent(PII, "filtered", { piiMask: true })
    expect(r.displayContent).toContain("[email masked]")
    expect(r.displayContent).toContain("[phone masked]")
    expect(r.displayContent).toContain("[ssn masked]")
    expect(r.displayContent).toContain("[card masked …1111]")
    expect(r.displayContent).toContain("1234567890123") // fails Luhn → not a card, left alone
    expect(r.rawContent).toBe(PII)
  })
  it("never masks in RAW mode", () => {
    expect(processContent(PII, "raw", { piiMask: true }).displayContent).toBe(PII)
  })
})

describe("processor failure", () => {
  const boom: Processor = { id: "boom", version: "0.0.1", run: () => { throw new Error("kaboom") } }
  it("falls back to raw display and records the error", () => {
    const r = processContent(MESSY, "filtered", { extraProcessors: [boom] })
    expect(r.displayContent).toBe(MESSY)
    expect(r.rawContent).toBe(MESSY)
    expect(r.processing.fallback).toBe(true)
    expect(r.processing.errors).toEqual([{ processor: "boom", message: "kaboom" }])
  })
  it("treats a processor returning non-string text as a failure", () => {
    const bad: Processor = { id: "bad", version: "1", run: (c) => ({ ...c, text: undefined as unknown as string }) }
    const r = processContent("x", "filtered", { extraProcessors: [bad] })
    expect(r.processing.fallback).toBe(true)
    expect(r.displayContent).toBe("x")
  })
  it("built-in list order is fixed, audit last", () => {
    const ids = filteredProcessors({ piiMask: true }).map((p) => p.id)
    expect(ids).toEqual(["markdown-normalize", "metadata-extract", "citation-attach", "pii-mask", "audit"])
  })
})

describe("rawContent is never mutated / mode switching never rewrites raw", () => {
  it("applyDisplayMode on a deep-frozen message works and returns raw unchanged", () => {
    const msg = deepFreeze({ id: "m", ...processContent(MESSY, "raw") })
    const f = applyDisplayMode(msg, "filtered")
    const back = applyDisplayMode(f, "raw")
    expect(f.rawContent).toBe(MESSY)
    expect(back.rawContent).toBe(MESSY)
    expect(back.displayContent).toBe(MESSY)
    expect(msg.displayContent).toBe(MESSY) // original object untouched
  })
  it("toggling a frame raw→filtered→raw many times keeps raw identical", () => {
    let frames = [{ id: "f", inputMode: "raw" as const, messages: [{ id: "m", ...processContent(MESSY, "raw") }] }]
    for (let i = 0; i < 6; i++) {
      const mode = i % 2 === 0 ? ("filtered" as const) : ("raw" as const)
      frames = reconcileFrameDisplay(frames.map((fr) => ({ ...fr, inputMode: mode }))) as typeof frames
      expect(frames[0].messages[0].rawContent).toBe(MESSY)
      expect(frames[0].messages[0].processing.mode).toBe(mode)
    }
  })
  it("reconcile returns the same array when nothing needs reprocessing", () => {
    const frames = [{ inputMode: "raw" as const, messages: [processContent("a", "raw")] }]
    expect(reconcileFrameDisplay(frames)).toBe(frames)
  })
  it("reconcile reprocesses when piiMask changes", () => {
    const frames = [{ inputMode: "filtered" as const, piiMask: true, messages: [processContent("a@b.co", "filtered")] }]
    expect(reconcileFrameDisplay(frames)[0].messages[0].displayContent).toBe("[email masked]")
  })
})

describe("legacy messages", () => {
  it("content → rawContent on load, verbatim, and display derived for frame mode", () => {
    const state = normalizeLoadedState({
      frames: [
        { id: "f1", inputMode: "filtered", messages: [{ id: "a", sender: "ai", type: "text", content: MESSY, timestamp: "2026-11-14T00:00:00Z" }] },
        { id: "f2", inputMode: "raw", messages: [{ id: "b", sender: "user", type: "text", content: MESSY, timestamp: "2026-11-14T00:00:00Z" }] },
      ],
    })
    const [a] = state.frames[0].messages
    const [b] = state.frames[1].messages
    expect(a.rawContent).toBe(MESSY)
    expect(a.processing.mode).toBe("filtered")
    expect((a as unknown as Record<string, unknown>).content).toBeUndefined()
    expect(b.rawContent).toBe(MESSY)
    expect(b.displayContent).toBe(MESSY)
  })
  it("existing rawContent wins over a stale content field", () => {
    const s = normalizeLoadedState({ frames: [{ id: "f", messages: [{ id: "m", rawContent: "orig", content: "other" }] }] })
    expect(s.frames[0].messages[0].rawContent).toBe("orig")
  })
})

describe("live /signalframe wiring", () => {
  it("templates produce messages with raw/display/processing", () => {
    for (const t of frameTemplates) {
      for (const m of createFrameFromTemplate(t).messages || []) {
        expect(typeof m.rawContent).toBe("string")
        expect(typeof m.displayContent).toBe("string")
        expect(m.processing.mode).toBe(t.defaultSettings.inputMode)
      }
    }
  })
  it("enhanced-frame-window renders displayContent and the hook reconciles every frames update", () => {
    const root = path.resolve(__dirname, "../..")
    const win = readFileSync(path.join(root, "components/signalframe/enhanced-frame-window.tsx"), "utf8")
    const hook = readFileSync(path.join(root, "hooks/useSignalFrame.ts"), "utf8")
    expect(win).toMatch(/\{m\.displayContent\}/)
    expect(win).not.toMatch(/\{m\.content\}/)
    expect(hook).toMatch(/setFramesState\(\(prev\) => reconcileFrameDisplay\(/)
    expect(hook).not.toMatch(/unfiltered|bypass/i)
  })
})
