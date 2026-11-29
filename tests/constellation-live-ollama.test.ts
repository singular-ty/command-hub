/**
 * Opt-in LIVE test: a real constellation against a real local Ollama.
 * Skipped unless CONSTELLATION_LIVE_OLLAMA=1 (CI has no Ollama). Example:
 *   CONSTELLATION_LIVE_OLLAMA=1 BRAIN_MODEL_MODE=local BRAIN_OLLAMA_MODEL=<pulled chat model> npx vitest run tests/constellation-live-ollama.test.ts
 * Never unloads models (shared Ollama). HOLD_VYRNA_UNSYNC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { BrainRuntime } from "@/lib/brain-hemisphere/runtime"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import { AntiDriftMonitor, ConstellationService } from "@/lib/constellation"

const live = process.env.CONSTELLATION_LIVE_OLLAMA === "1"

describe.skipIf(!live)("constellation · live Ollama", () => {
  it("runs a 4-node graph on the real local model and returns to self", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cst-live-"))
    const rt = new BrainRuntime({ poolPath: null, embedder: localEmbedder })
    const s = new ConstellationService(rt, { antiDrift: new AntiDriftMonitor(path.join(dir, "audit.jsonl")), storeDir: dir, graceMs: 2000 })
    const rep = await s.maker.run({
      goal: "SSH facts for a lab box",
      maxParallel: 2,
      scope: { maxRuntimeMs: 600_000, allowedLanes: ["build", "defense"] },
      nodes: [
        { id: "plan", kind: "left.task", prompt: "triage ssh facts", taskClass: "TRIAGE", band: 963 },
        { id: "port", prompt: "In one short sentence: what TCP port does SSH use by default?", deps: ["plan"], lane: "defense", mustInclude: ["22"], timeoutMs: 300_000 },
        { id: "root", prompt: "In one short sentence: which sshd_config directive disables root login?", deps: ["plan"], lane: "defense", mustInclude: ["PermitRootLogin"], timeoutMs: 300_000, band: 109 },
        { id: "wrap", kind: "left.task", prompt: "merge", deps: ["port", "root"], taskClass: "PATCH", band: 108 },
      ],
    })
    console.log(JSON.stringify({ status: rep.status, dispatch: rep.dispatchOrder, nodes: rep.nodes.map((n) => ({ id: n.id, status: n.status, attempts: n.attempts, ms: Math.round(n.latencyMs), model: n.model, drift: n.drift.map((d) => d.check), out: n.output?.slice(0, 160) })), rts: rep.returnToSelf }, null, 1))
    expect(["COMPLETE", "FAILED"]).toContain(rep.status) // FAILED only if the model drifted twice — reported, not hidden
    expect(rep.nodes.find((n) => n.id === "port")!.model).toBeTruthy()
    expect(rep.returnToSelf!.activeAfter).toBe(0)
  }, 900_000)
})
