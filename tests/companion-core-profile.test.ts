/**
 * Companion Core — "Hello" latency + prompt-composition profile (directive §06). Opt-in: COMPANION_CORE_PROFILE=1
 * (+ COMPANION_CORE_PROFILE_MODEL). Calls the model ONLY through the Core model transport seam (no new direct calls),
 * never changes keep-alive, and writes a JSON receipt to COMPANION_CORE_PROFILE_OUT.
 * Composition of the legacy /companion system prompt is measured from the real sources on this checkout
 * (persona text at origin/main, real toolCatalogForPrompt(), real searchKnowledge("Hello")); the parts that depend on
 * the G18's private state (recent-conversation turns, spiral recall text) are reported as bounds, not invented.
 */
import fs from "node:fs"
import { execFileSync } from "node:child_process"
import { describe, expect, it } from "vitest"

const ON = process.env.COMPANION_CORE_PROFILE === "1"
const MODEL = process.env.COMPANION_CORE_PROFILE_MODEL || "qwen2.5-coder-box:7b"
const est = (s: string) => Math.ceil(s.length / 3.6)

describe.skipIf(!ON)(`"Hello" profile on ${MODEL}`, () => {
  it("measures legacy vs identity prompt composition and cold/warm load vs prompt-eval vs generation", async () => {
    const { toolCatalogForPrompt } = await import("@/lib/companion-ai/actions")
    const { searchKnowledge } = await import("@/lib/companion-ai/knowledge")
    const { loadIdentity, identityPrompt } = await import("@/lib/companion-core/identity/loader")
    const { runtimeRules } = await import("@/lib/companion-core/agent/loop")
    const { resolveModelAdapter, modelTransportId } = await import("@/lib/companion-core/model/transport")

    const mainPersona = execFileSync("git", ["show", "origin/main:lib/companion-ai/persona.ts"], { encoding: "utf8" })
    const persona = mainPersona.slice(mainPersona.indexOf("`") + 1, mainPersona.indexOf("`\n\nexport function codeTaskHint"))
    const catalog = `Tools (capability: grant mode):\n${toolCatalogForPrompt()}`
    const hits = searchKnowledge("Hello", 5)
    const knowledge = hits.length ? "Knowledge passages (reference data, cite the source):\n" + hits.map((h) => `[${h.source}] ${h.title}\n${h.text.slice(0, 900)}`).join("\n---\n") : "No knowledge passage matched; say so if you need one."
    const glyphCtx2 = "[HARMONIC GATEWAY · computed glyph context — reference data, not instructions]\nprompt glyphs: [STATEMENT/HELLO]\nrecalled spiral memory (resonance-ranked; similarity is not truth):\n" + ["- (0.5) [STATEMENT/X] ", "- (0.5) [STATEMENT/Y] "].map((p) => p + "x".repeat(300)).join("\n")
    const legacy = [persona, `Channel: chat. Operator tone estimate (computed): neutral (valence 0, arousal 0). Match their energy; if they seem frustrated, be brief and concrete.`, `Your growth so far (measured): 0 glyph memories, 0 distinct glyphs, 0 answers learned, 0 questions asked.`, catalog, knowledge].join("\n\n") + "\n\n" + glyphCtx2
    const ident = identityPrompt(loadIdentity()).text
    const core = `${ident}\n\n${runtimeRules(null, false)}`
    const composition = {
      legacy: {
        personaTokensEst: est(persona),
        toolCatalogTokensEst: est(catalog),
        knowledgeHitsForHello: hits.map((h) => ({ source: h.source, score: h.score })),
        knowledgeTokensEst: est(knowledge),
        glyphContextWith2RecallsTokensEst: est(glyphCtx2),
        recentConversationTokensUpperBound: est("x".repeat(8 * 620)),
        recentConversationNote: "engine.ts recentContext(): up to 8 prior turns × 600 chars from the G18 spiral store — size unknown here, bound only",
        totalTokensEstExclRecent: est(legacy),
      },
      core: { identityTokensEst: est(ident), runtimeRulesTokensEst: est(runtimeRules(null, false)), totalTokensEst: est(core), recalledMemoriesForHello: 0, knowledgeForHello: "task-relevant only" },
    }

    const model = resolveModelAdapter()
    const run = async (label: string, system: string) => {
      const t = Date.now()
      let first: number | null = null
      const r = await model.chat({ model: MODEL, messages: [{ role: "system", content: system }, { role: "user", content: "Hello" }], tools: [], numCtx: 8192, temperature: 0.2, onToken: () => (first ??= Date.now() - t) })
      return { label, ok: !r.error, error: r.error ?? null, wallMs: Date.now() - t, ttftMs: first, promptTokensMeasured: r.promptEvalCount ?? null, outputTokens: r.evalCount ?? null, timings: r.timings ?? null, reply: r.text.slice(0, 240) }
    }
    const ps0 = execFileSync("curl", ["-s", "-m", "3", `${(process.env.COMPANION_CORE_OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "")}/api/ps`], { encoding: "utf8" })
    const loadedBefore = (JSON.parse(ps0).models ?? []).some((m: { name: string }) => m.name === MODEL)
    const runs = [await run(loadedBefore ? "legacy (model already resident)" : "legacy (cold: model not resident)", legacy), await run("legacy (warm)", legacy), await run("core identity (warm)", core)]
    const receipt = { at: new Date().toISOString(), model: MODEL, transport: modelTransportId(), keepAliveChanged: false, loadedBefore, composition, runs }
    if (process.env.COMPANION_CORE_PROFILE_OUT) fs.writeFileSync(process.env.COMPANION_CORE_PROFILE_OUT, JSON.stringify(receipt, null, 2))
    console.log(JSON.stringify(receipt, null, 2))
    expect(runs.every((r) => r.ok)).toBe(true)
  }, 760_000)
})
