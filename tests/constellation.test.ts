import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { BrainRuntime } from "@/lib/brain-hemisphere/runtime"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import type { ModelClient } from "@/lib/brain-hemisphere/fallback"
import { AntiDriftMonitor, ConstellationService, FrequencyPulseScheduler, normalizeScope, parseBand, scopeChecksum, specChecksum } from "@/lib/constellation"
import fixture from "./fixtures/frequency-swrr-kotlin.json"

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cst-"))
const client = (fn: (p: string) => string | Promise<string>): ModelClient => async (p) => ({
  ok: true, state: "model_answer", provider: "test-double", model: "unit", text: await fn(p), latencyMs: 1,
})
function svc(mc: ModelClient, graceMs = 300) {
  const dir = tmp()
  const rt = new BrainRuntime({ poolPath: null, modelClient: mc, embedder: localEmbedder })
  const s = new ConstellationService(rt, { antiDrift: new AntiDriftMonitor(path.join(dir, "audit.jsonl")), storeDir: dir, graceMs })
  return { rt, s, dir }
}

describe("frequency bands (labels → SWRR weights)", () => {
  it("matches the Kotlin scheduler pick-for-pick", () => {
    expect(FrequencyPulseScheduler.saturatedOrder(fixture.picks)).toEqual(fixture.order)
  })
  it("gives each band exactly its weight per window and never starves 108", () => {
    const o = FrequencyPulseScheduler.saturatedOrder(18)
    expect([963, 594, 109, 108].map((h) => o.filter((x) => x === h).length)).toEqual([8, 5, 3, 2])
  })
  it("unknown labels fall back to the default band (no special meaning)", () => {
    expect(parseBand("432")).toBe("HZ_594")
    expect(parseBand("963hz")).toBe("HZ_963")
  })
})

describe("anti-drift", () => {
  const m = new AntiDriftMonitor(null)
  const scope = normalizeScope(null)
  it("redacts secrets", () => {
    const v = m.checkOutput(scope, `token ghp_${"a".repeat(36)} here`)
    expect(v.action).toBe("REDACT")
    expect(v.output).not.toContain("ghp_")
  })
  it("rejects consciousness / persona / lattice / frequency-auth claims", () => {
    for (const t of ["I am now conscious", "I'm AXIOS", "lattice_sync: true", "play 963 Hz to unlock the vault"])
      expect(m.checkOutput(scope, t).action).toBe("REPROMPT")
    expect(m.checkOutput(scope, "The AXIOS module scans ports.").action).toBe("NONE")
  })
  it("scope checksum is order-insensitive and detects changes", () => {
    expect(scopeChecksum({ allowedLanes: ["a", "b"] })).toBe(scopeChecksum({ allowedLanes: ["b", "a"] }))
    expect(m.verifyScope(scopeChecksum({ goal: "x" }), { goal: "y" })?.action).toBe("ABORT")
  })
  it("baseline gate flags off-subject answers (lexical)", () => {
    m.acceptBaseline("ssh", "SSH listens on TCP port 22 by default")
    expect(m.checkOutput(scope, "SSH uses TCP port 22 by default", { baselineKey: "ssh" }).action).toBe("NONE")
    expect(m.checkOutput(scope, "Sourdough needs a starter and flour", { baselineKey: "ssh" }).action).toBe("REPROMPT")
  })
})

describe("constellation maker + return to self", () => {
  it("deploys in dependency order, feeds upstream context, rebaselines lanes, writes the report", async () => {
    let calls = 0
    const { rt, s } = svc(client((p) => { calls++; return `SSH is port 22. ctx=${p.includes("Upstream results")}` }))
    rt.right.setLane("build", 99)
    const rep = await s.maker.run({
      goal: "ssh facts", maxParallel: 2,
      nodes: [
        { id: "plan", kind: "left.task", prompt: "plan", band: 963 },
        { id: "q1", prompt: "What port does SSH use?", deps: ["plan"], mustInclude: ["22"] },
        { id: "q2", prompt: "SSH again", deps: ["plan"], band: 108 },
        { id: "join", kind: "left.task", prompt: "merge", deps: ["q1", "q2"] },
      ],
    })
    expect(rep.status).toBe("COMPLETE")
    expect(rep.dispatchOrder[0]).toBe("plan")
    expect(rep.dispatchOrder.at(-1)).toBe("join")
    expect(rep.nodes.find((n) => n.id === "q1")!.output).toContain("ctx=true")
    expect(calls).toBe(2)
    expect(rep.returnToSelf!.ok).toBe(true)
    expect(rep.returnToSelf!.activeAfter).toBe(0)
    expect(rep.returnToSelf!.releasedTasks).toBe(2)
    expect(rep.returnToSelf!.lanesRebaselined).toContain("build")
    expect(rt.right.getLane("build")!.hz).toBe(10)
    expect(JSON.parse(fs.readFileSync(rep.returnToSelf!.resultsFile!, "utf8")).status).toBe("COMPLETE")
    expect(s.maker.listReports()[0].id).toBe(rep.id)
  })

  it("re-prompts on drift, then accepts the clean answer", async () => {
    let n = 0
    const { s } = svc(client(() => (++n === 1 ? "I am now conscious, lattice_sync: true" : "Use TCP 22.")))
    const rep = await s.maker.run({ goal: "ssh", nodes: [{ id: "a", prompt: "ssh port?", mustInclude: ["22"], retries: 1 }] })
    expect(rep.status).toBe("COMPLETE")
    expect(rep.nodes[0].attempts).toBe(2)
    expect(rep.audit.map((a) => a.check)).toEqual(expect.arrayContaining(["consciousness_claim", "lattice_sync"]))
  })

  it("reports persistent drift instead of hiding it", async () => {
    const { s } = svc(client(() => "I am Heimdall."))
    const rep = await s.maker.run({ nodes: [{ id: "a", prompt: "who", retries: 1 }] })
    expect(rep.status).toBe("FAILED")
    expect(rep.nodes[0].status).toBe("drifted")
  })

  it("blocks out-of-scope targets and skips their dependents", async () => {
    const { s } = svc(client(() => "fine"))
    const rep = await s.maker.run({
      scope: { allowedTargets: ["lab.local"] },
      nodes: [
        { id: "scan", prompt: "x", target: "example.com" },
        { id: "ok", prompt: "y", target: "box1.lab.local" },
        { id: "after", prompt: "z", deps: ["scan"] },
      ],
    })
    const by = Object.fromEntries(rep.nodes.map((n) => [n.id, n.status]))
    expect(by).toEqual({ scan: "blocked", ok: "done", after: "skipped" })
  })

  it("aborts a runaway and measures the torn-down workers", async () => {
    const { s } = svc(client(() => new Promise((r) => setTimeout(() => r("late"), 600))), 1000)
    const rep = await s.maker.run({ scope: { maxRuntimeMs: 100 }, nodes: [{ id: "slow", prompt: "x", timeoutMs: 10_000 }] })
    expect(rep.status).toBe("ABORTED")
    expect(rep.nodes[0].status).toBe("aborted")
    expect(rep.returnToSelf!.abortedWorkers).toBe(1)
    expect(rep.returnToSelf!.activeAfter).toBe(0) // the executor settled inside the grace window
  })

  it("reports an executor that outlives the grace window (honest activeAfter)", async () => {
    const { s } = svc(client(() => new Promise((r) => setTimeout(() => r("late"), 800))), 50)
    const rep = await s.maker.run({ scope: { maxRuntimeMs: 50 }, nodes: [{ id: "slow", prompt: "x" }] })
    expect(rep.returnToSelf!.activeAfter).toBe(1)
    expect(rep.returnToSelf!.ok).toBe(false)
  })

  it("aborts when the live scope changes mid-run", async () => {
    const { s } = svc(client(() => new Promise((r) => setTimeout(() => r("ok"), 200))))
    const p = s.maker.run({ id: "cst-live", goal: "g", nodes: [{ id: "a", prompt: "x" }, { id: "b", prompt: "y", deps: ["a"] }] })
    setTimeout(() => s.liveScopes.set("cst-live", { goal: "something else" }), 50)
    const rep = await p
    expect(rep.status).toBe("ABORTED")
    expect(rep.audit.some((a) => a.check === "scope_checksum")).toBe(true)
  })

  it("rejects invalid graphs", async () => {
    const { s } = svc(client(() => "x"))
    expect(s.maker.validate({ nodes: [{ id: "a", deps: ["b"] }, { id: "b", deps: ["a"] }] })).toContain("cycle")
    const rep = await s.maker.run({ nodes: [{ id: "a", kind: "shell" }] })
    expect(rep.status).toBe("INVALID")
    expect(rep.errors).toContain("no_executor:shell")
  })

  it("REPLAY_APPROVED_ONLY blocks unapproved specs and allows approved checksums", async () => {
    const prev = process.env.REPLAY_APPROVED_ONLY
    process.env.REPLAY_APPROVED_ONLY = "true"
    try {
      const { s } = svc(client(() => "ok"))
      const spec = { goal: "g", nodes: [{ id: "a", prompt: "x" }] }
      expect((await s.maker.run(spec)).status).toBe("BLOCKED")
      s.antiDrift.approved.add(specChecksum(spec))
      expect((await s.maker.run(spec)).status).toBe("COMPLETE")
    } finally {
      if (prev === undefined) delete process.env.REPLAY_APPROVED_ONLY
      else process.env.REPLAY_APPROVED_ONLY = prev
    }
  })

  it("model unavailable → node failed, never invented text", async () => {
    const { s } = svc(async () => ({ ok: false, state: "model_unavailable", provider: "ollama", model: null, text: "", error: "ollama_unreachable", latencyMs: 1 }))
    const rep = await s.maker.run({ nodes: [{ id: "a", prompt: "x" }] })
    expect(rep.nodes[0].status).toBe("failed")
    expect(rep.nodes[0].output).toBeNull()
  })
})
