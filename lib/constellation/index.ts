/**
 * Constellation service bound to the in-process brain runtime (lib/brain-hemisphere).
 * Executors: brain.ask (symbolic pool → Ollama/LLM fallback per BRAIN_MODEL_MODE),
 * left.task (LeftHemisphere OO tasking), recall (RightHemisphere glyph/lane recall).
 * No shell / network-target executors: nodes with a `target` are scope-gated and there is
 * deliberately no executor that touches third-party hosts.
 */
import { getBrainRuntime, type BrainRuntime } from "@/lib/brain-hemisphere/runtime"
import { makeTask } from "@/lib/brain-hemisphere/hemispheres"
import { ollamaBase } from "@/lib/brain-hemisphere/embedder"
import { makeSymbol, normalizeQuery } from "@/lib/brain-hemisphere/pool"
import { AntiDriftMonitor, type DriftScope, normalizeScope } from "./antidrift"
import { ConstellationMaker, type NodeExecutor } from "./maker"

export * from "./antidrift"
export * from "./frequency"
export * from "./maker"

/** Ask Ollama to drop a model from memory now (keep_alive: 0) — frees VRAM/RAM on return-to-self. */
export async function unloadOllamaModel(model: string, timeoutMs = 3000): Promise<boolean> {
  try {
    const r = await fetch(`${ollamaBase()}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    return r.ok
  } catch {
    return false
  }
}

export function makeExecutors(rt: BrainRuntime): Record<string, NodeExecutor> {
  return {
    "brain.ask": async (n, prompt) => {
      const r = await rt.ask({ action: "ask", query: prompt.slice(0, 4000), lane: n.lane, taskClass: n.taskClass, noLearn: true })
      return { ok: !!(r.ok && r.answer), output: r.answer ?? "", badge: r.badge ?? null, model: r.provider === "ollama" ? (r.model ?? null) : null, error: r.error ?? (r.ok ? null : r.state ?? null) }
    },
    "left.task": async (n, prompt) => {
      const kind = n.taskClass === "PATCH" ? "PATCH" : n.taskClass === "TRIAGE" ? "TRIAGE" : "OO_TASK"
      const r = rt.left.postSync(makeTask({ id: n.id, kind, title: prompt.slice(0, 200), lane: n.lane, taskClass: n.taskClass }))
      return { ok: true, output: r.result, badge: r.badge }
    },
    recall: async (n, prompt) => {
      const p = prompt.trim()
      const syms = rt.right.recall(p && p.length <= 8 ? p : null, n.lane)
      return syms.length
        ? { ok: true, output: syms.map((s) => `${s.glyph} ${s.lesson}`).join("\n"), badge: "SYMBOLIC_FAST" }
        : { ok: false, output: "", badge: "TOKEN_FALLBACK", error: "no_symbols" }
    },
  }
}

export class ConstellationService {
  readonly antiDrift: AntiDriftMonitor
  readonly maker: ConstellationMaker
  readonly liveScopes = new Map<string, Partial<DriftScope>>()
  constructor(readonly rt: BrainRuntime, opts: { antiDrift?: AntiDriftMonitor; storeDir?: string | null; graceMs?: number } = {}) {
    this.antiDrift = opts.antiDrift ?? new AntiDriftMonitor()
    this.maker = new ConstellationMaker(
      makeExecutors(rt),
      this.antiDrift,
      {
        release: (ids) => rt.left.release(ids),
        lanes: () => ({ lanes: rt.right.listLanes(), base: rt.right.baseHzMap() }),
        rebaseline: (ids) => rt.right.rebaseline(ids),
        unloadModel: (m) => unloadOllamaModel(m),
        liveScope: (id) => this.liveScopes.get(id) ?? null,
        writeBack: (n, out) => {
          rt.pool.putLearned(
            makeSymbol({
              glyph: "✧", lesson: out.slice(0, 160), lane: n.lane ?? "build", hz: rt.right.getLane(n.lane ?? "build")?.hz ?? 7.83,
              mode: (n.taskClass ?? "BUILD").toUpperCase(), taskClass: (n.taskClass ?? "BUILD").toUpperCase(), tags: ["constellation", n.id],
              query: normalizeQuery(n.prompt ?? ""), answer: out, source: "model", confidence: 0.5, verified: false, tier: "learned",
            }),
          )
          rt.persist()
          return true
        },
      },
      opts.storeDir,
      opts.graceMs,
    )
  }

  /** Standalone return-to-self (no constellation running): rebaseline lanes, audit it. */
  returnToSelf() {
    const lf = this.antiDrift.laneDrift(normalizeScope(null), this.rt.right.listLanes(), this.rt.right.baseHzMap())
    for (const f of lf) this.antiDrift.audit(null, null, f)
    const rebased = this.rt.right.rebaseline()
    return { lanesRebaselined: rebased, running: [...this.maker.running.keys()], ok: true }
  }
}

const g = globalThis as unknown as { __constellationService?: ConstellationService }
export function getConstellationService(): ConstellationService {
  if (!g.__constellationService) g.__constellationService = new ConstellationService(getBrainRuntime())
  return g.__constellationService
}
