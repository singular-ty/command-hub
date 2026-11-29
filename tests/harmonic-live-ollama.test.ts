/**
 * Opt-in LIVE test: the harmonic gateway against a real local Ollama (skipped unless HARMONIC_LIVE_OLLAMA=1).
 *   HARMONIC_LIVE_OLLAMA=1 HARMONIC_LOCAL_MODEL=huihui_ai/qwen3-abliterated:14b npx vitest run tests/harmonic-live-ollama.test.ts
 * Uses the real embedder pick (nomic-embed-text when pulled). Writes only to a temp dir. HOLD_VYRNA_UNSYNC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { AntiDriftMonitor } from "@/lib/constellation/antidrift"
import { HarmonicGateway, OperatorBaseline, SpiralMemory } from "@/lib/harmonic"

describe.skipIf(process.env.HARMONIC_LIVE_OLLAMA !== "1")("harmonic gateway · live Ollama", () => {
  it("answers through glyph compile → recall → anti-drift → memory", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harm-live-"))
    const g = new HarmonicGateway({
      memory: new SpiralMemory(path.join(dir, "spiral.json")),
      baseline: new OperatorBaseline(path.join(dir, "baseline.json")),
      antiDrift: new AntiDriftMonitor(path.join(dir, "audit.jsonl")),
    })
    const r1 = await g.call({ provider: "ollama", prompt: "In one short sentence: what TCP port does SSH use by default?", mustInclude: ["22"], timeoutMs: 300_000 })
    console.log(JSON.stringify({ text: r1.text, embedder: r1.embedder, tuning: r1.tuning?.prompt, rts: r1.returnToSelf, latency: r1.latencyMs }))
    expect(r1.ok).toBe(true)
    expect(r1.text).toMatch(/22/)
    const r2 = await g.call({ provider: "ollama", prompt: "Which port does SSH listen on?", timeoutMs: 300_000 })
    expect(r2.recall.length).toBeGreaterThan(0)
  }, 900_000)
})
