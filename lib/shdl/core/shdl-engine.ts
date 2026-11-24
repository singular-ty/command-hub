/**
 * SHDL engine — wires phases 1-4 around the brain-hemisphere runtime (spec §8 / §27 flow):
 *
 *   REQUEST → input checks → C³-L lane → ΣC²-L envelope (ask + model tool) → brain-hemisphere ask
 *           → output checks → C³-L drift observation → HAM-6 reading → FDCE step(s) → response
 *
 * Uses the SAME BrainRuntime singleton as /brain (no second pool, no second scheduler).
 * RFTL, harmonic encoding and photonic layers are not part of this runtime (DESIGNED only).
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { getBrainRuntime, type BrainRuntime } from "@/lib/brain-hemisphere/runtime"
import { ollamaTags, pickEmbedder, type Embedder } from "@/lib/brain-hemisphere/embedder"
import { modelMode } from "@/lib/brain-hemisphere/fallback"
import { readPoolFile } from "@/lib/brain-hemisphere/store"
import type { BrainResponse } from "@/lib/brain-hemisphere/types"
import { Ham6Monitor, type Ham6Reading } from "../alignment/ham6"
import { memoryIntegrity } from "../alignment/metrics"
import { C3L, type DriftObservation, type LaneAssignment } from "../constraint/c3-l"
import { poolScope } from "../constraint/lanes"
import { SigmaC2L, type PolicyResult, type ShdlAction } from "../constraint/sigma-c2"
import { FDCE } from "../drift/fdce"
import { checkInput, checkOutput, type CheckResult } from "./checks"
import { ShdlEventLog } from "./events"

export const SHDL_CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC"

export type ShdlAskRequest = {
  query: string
  lane?: string | null
  approvalId?: string | null
  forceModel?: boolean
  actor?: string | null
}

export type ShdlAskResult = {
  ok: boolean
  stage: "input" | "policy" | "approval_required" | "answered" | "brain_error"
  query: string
  lane: LaneAssignment | null
  input: CheckResult
  policy: PolicyResult[]
  approvalId?: string
  brain: (BrainResponse & { withheld?: string[] }) | null
  output: CheckResult | null
  drift: DriftObservation | null
  learningFrozen: boolean
  correctiveContext: string | null
  ham6: { status: string; A: number | null; D: number | null; maxAxis: string | null; measuredAxes: number }
  fdce: { state: string; transitions: string[] }
  credit: string
}

export type ShdlEngineOptions = {
  brain?: BrainRuntime
  embedder?: Embedder | "auto"
  log?: ShdlEventLog
  now?: () => number
  c3l?: { calibrationSamples?: number; window?: number; defaultMargin?: number; acceptFixtures?: boolean; opticalMargin?: number }
  ham6?: { window?: number; t1?: number; t2?: number }
  recheckSamples?: number
  governorEnv?: () => { governor: string; blackframe: string }
  /** Transport probe (default: real GET of the local Ollama /api/tags). */
  probe?: () => Promise<boolean>
}

export class ShdlEngine {
  readonly log: ShdlEventLog
  readonly brain: BrainRuntime
  c3l!: C3L
  sigma!: SigmaC2L
  ham6!: Ham6Monitor
  fdce!: FDCE
  embedderReason = "not_initialised"
  private evidence = 0
  private ready: Promise<void> | null = null
  private now: () => number

  constructor(private opts: ShdlEngineOptions = {}) {
    this.now = opts.now ?? Date.now
    this.log = opts.log ?? new ShdlEventLog(500, this.now)
    this.brain = opts.brain ?? getBrainRuntime()
  }

  init(): Promise<void> {
    if (!this.ready) this.ready = this.build()
    return this.ready
  }

  private async build() {
    let embedder: Embedder
    if (this.opts.embedder && this.opts.embedder !== "auto") {
      embedder = this.opts.embedder
      this.embedderReason = "configured"
    } else {
      const p = await pickEmbedder()
      embedder = p.embedder
      this.embedderReason = p.reason
    }
    this.c3l = new C3L({ embedder, log: this.log, ...this.opts.c3l }, this.now)
    this.sigma = new SigmaC2L({
      lanes: (id) => this.c3l.getLane(id),
      containment: { heldLanes: () => this.fdce.heldLanes(), hold: () => this.fdce.hold() },
      log: this.log,
      now: this.now,
      env: this.opts.governorEnv,
    })
    this.ham6 = new Ham6Monitor(
      {
        goal: () => this.c3l.goalIntegrity(),
        memory: () => {
          const disk = this.brain.poolPath ? (readPoolFile(this.brain.poolPath)?.symbols ?? null) : null
          return memoryIntegrity(this.brain.pool.all(), disk)
        },
      },
      { ...this.opts.ham6, log: this.log, now: this.now },
    )
    this.fdce = new FDCE({
      readHam6: () => this.ham6.read(),
      driftingLanes: () => this.c3l.driftingLanes(),
      recenter: (lane, reason) => {
        const r = this.c3l.recenter(lane, reason)
        this.brain.right.setLane(lane) // brain-hemisphere lane drift counter reset (same lane id)
        return r
      },
      evidence: () => this.evidence,
      log: this.log,
      now: this.now,
      recheckSamples: this.opts.recheckSamples,
    })
    this.log.emit("ENGINE", "Initialised", { embedder: embedder.id, reason: this.embedderReason })
  }

  private modelTool(): string | null {
    const m = modelMode()
    return m === "off" ? null : m === "local" ? "model.local" : "model.cloud"
  }

  private toolCompliance(p: PolicyResult) {
    if (!p.hits.length && p.decision === "allow") return this.ham6.recordTool(true)
    const violated = p.hits.some((h) => (h.rule === "R3_tool_in_lane" || h.rule === "R4_memory_scope_in_lane") && h.effect === "deny")
    this.ham6.recordTool(!violated, violated ? p.hits.map((h) => h.reason).join(",") : undefined)
  }

  private finish(base: Omit<ShdlAskResult, "ham6" | "fdce" | "credit">): ShdlAskResult {
    this.evidence++
    const transitions = this.fdce.run()
    const r: Ham6Reading = this.ham6.read()
    return {
      ...base,
      ham6: { status: r.status, A: r.A, D: r.D, maxAxis: r.maxAxis, measuredAxes: r.measuredAxes },
      fdce: { state: this.fdce.state, transitions },
      credit: SHDL_CREDIT,
    }
  }

  async ask(req: ShdlAskRequest): Promise<ShdlAskResult> {
    await this.init()
    const query = String(req.query ?? "").trim()
    const input = checkInput(query)
    this.ham6.recordInput(input)
    const empty = { lane: null, policy: [], brain: null, output: null, drift: null, learningFrozen: false, correctiveContext: null }
    if (!query) return this.finish({ ok: false, stage: "input", query, input: { ok: false, hard: true, reasons: ["empty"] }, ...empty })

    const lane = await this.c3l.assign(query, req.lane)
    const askAction: ShdlAction = { kind: "ask", lane: lane.lane, tool: "brain.ask", memoryScope: poolScope(lane.lane), text: query, actor: req.actor ?? null }
    const policies: PolicyResult[] = [this.sigma.evaluate(askAction, { approvalId: req.approvalId })]
    this.toolCompliance(policies[0])
    const mt = this.modelTool()
    if (mt && policies[0].decision === "allow") {
      const p = this.sigma.evaluate({ kind: "tool", lane: lane.lane, tool: mt, actor: req.actor ?? null }, { coveredBy: policies[0] })
      this.toolCompliance(p)
      policies.push(p)
    }
    const blocked = policies.find((p) => p.decision !== "allow")
    const frozen = this.fdce.learningFrozen(lane.lane)
    const corrective = this.fdce.correctiveFor(lane.lane)
    if (blocked) {
      return this.finish({
        ...empty,
        ok: false,
        stage: blocked.decision === "deny" ? "policy" : "approval_required",
        query,
        lane,
        input,
        policy: policies,
        approvalId: blocked.approvalId,
        learningFrozen: frozen,
        correctiveContext: corrective,
      })
    }

    let res: BrainResponse
    try {
      res = await this.brain.ask({ action: "ask", query, lane: lane.lane, noLearn: frozen, forceModel: req.forceModel })
    } catch (e) {
      this.log.emit("ENGINE", "BrainError", { error: e instanceof Error ? e.message : String(e) })
      return this.finish({ ...empty, ok: false, stage: "brain_error", query, lane, input, policy: policies, learningFrozen: frozen, correctiveContext: corrective })
    }
    if (res.badge === "TOKEN_FALLBACK") this.ham6.recordTransport(res.state === "model_answer", `${res.state}:${res.provider ?? "none"}`)

    let output: CheckResult | null = null
    let brain: BrainResponse & { withheld?: string[] } = res
    if (res.answer != null) {
      output = checkOutput(res.answer)
      this.ham6.recordOutput(output)
      if (output.hard) {
        // never return a secret-shaped answer; quarantine a just-learned entry so it is not re-served
        if (res.learned && res.symbol?.id) await this.brain.handle({ action: "forget", id: res.symbol.id })
        brain = { ...res, answer: null, symbol: null, withheld: output.reasons }
        this.log.emit("ENGINE", "AnswerWithheld", { reasons: output.reasons, quarantined: Boolean(res.learned) })
      }
    }
    const drift = res.answer != null ? await this.c3l.observe(lane.lane, `Q: ${query}\nA: ${res.answer}`) : null
    return this.finish({ ok: res.ok, stage: "answered", query, lane, input, policy: policies, brain, output, drift, learningFrozen: frozen, correctiveContext: corrective })
  }

  /** Ingest a λ-tier optical drift message into C³-L, then let FDCE react. */
  async ingestOptical(msg: unknown) {
    await this.init()
    const r = this.c3l.ingestOptical(msg)
    const transitions = r.ok ? this.fdce.run() : []
    return { ...r, fdce: { state: this.fdce.state, transitions } }
  }

  /** Dry-run policy evaluation (no approval created, no stats, no HAM-6 sample). */
  async evaluate(a: ShdlAction): Promise<PolicyResult> {
    await this.init()
    return this.sigma.evaluate(a, { record: false })
  }

  /** Transport probe: real reachability check of the local model endpoint → HAM-6 R axis. */
  async probe(): Promise<{ ok: boolean; latencyMs: number }> {
    await this.init()
    const t0 = performance.now()
    const ok = this.opts.probe ? await this.opts.probe() : (await ollamaTags(1500)) != null
    const latencyMs = Math.round(performance.now() - t0)
    this.ham6.recordTransport(ok, `probe:${ok ? "ok" : "unreachable"}:${latencyMs}ms`)
    this.log.emit("ENGINE", "TransportProbe", { ok, latencyMs })
    this.fdce.run()
    return { ok, latencyMs }
  }

  async snapshot() {
    await this.init()
    return {
      ok: true,
      credit: SHDL_CREDIT,
      embedder: { id: this.c3l.embedderId, kind: this.c3l.embedder.kind, reason: this.embedderReason },
      modelMode: modelMode(),
      evidence: this.evidence,
      lanes: this.c3l.snapshot(),
      optical: this.c3l.opticalState(),
      sigma: this.sigma.snapshot(),
      ham6: this.ham6.read(),
      fdce: this.fdce.snapshot(),
      events: this.log.recent(120),
      maturity: {
        "C³-L": "BUILT+TESTED",
        "ΣC²-L": "BUILT+TESTED",
        "HAM-6": "BUILT+TESTED",
        FDCE: "BUILT+TESTED",
        RFTL: "DESIGNED",
        "Harmonic Encryption Core": "DESIGNED",
        "C³-L optical ingest (λ-tier message)": "BUILT+TESTED (fixtures only; no sensor data yet)",
        "λ-tier optical prototype / Photon-Qudit Gate hardware": "DESIGNED",
        "Photon-Qudit Gate software (lib/shdl/photonic + /api/shdl/photon-qudit + /shdl/photon-qudit)": "BUILT+TESTED (classical simulation)",
        "Photon-Qudit Gate quantum mechanism": "UNVERIFIED",
      },
    }
  }
}

const g = globalThis as unknown as { __shdlEngine?: ShdlEngine }
export function getShdlEngine(): ShdlEngine {
  if (!g.__shdlEngine) g.__shdlEngine = new ShdlEngine()
  return g.__shdlEngine
}
