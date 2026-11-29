/**
 * ConstellationMaker — task / AI-deployment graphs with RETURN TO SELF. TS port of
 * ty.brain.ConstellationMaker (Kotlin canonical; the Kotlin one is a real coroutine
 * supervisor, this one is Promise-based inside the Next.js process).
 *
 * make → validate (ids, deps, Kahn cycle check, scope size, executors) → governor gate →
 * deploy (one worker per ready node, frequency-band SWRR order, bounded parallelism,
 * per-node timeout + AbortSignal, anti-drift on every output, φ-backoff re-prompt) →
 * RETURN TO SELF: abort every live worker, wait a bounded grace for them to settle
 * (activeAfter is MEASURED — a model call that ignores the abort is reported, not hidden),
 * release left-hemisphere task objects, rebaseline drifted sigma lanes, optional Ollama model
 * unload (keep_alive:0 — frees VRAM/RAM), optional pool write-back (learned tier, unverified),
 * write BRAIN_DATA_DIR/constellations/<id>.json, mark COMPLETE / ABORTED / FAILED.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false.
 */
import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { phiBackoffMs } from "@/lib/brain-hemisphere/pulseMath"
import { AntiDriftMonitor, type DriftAuditEntry, type DriftFinding, type DriftScope, normalizeScope, scopeChecksum } from "./antidrift"
import { type BandStats, FrequencyPulseScheduler, parseBand } from "./frequency"

export type ConstellationNode = {
  id: string
  kind?: string
  prompt?: string
  deps?: string[]
  band?: string | number
  lane?: string
  taskClass?: string
  target?: string | null
  mustInclude?: string[]
  mustNotInclude?: string[]
  maxChars?: number | null
  timeoutMs?: number
  retries?: number
  baselineKey?: string | null
}

export type ConstellationSpec = {
  id?: string
  goal?: string
  nodes: ConstellationNode[]
  scope?: Partial<DriftScope> | null
  maxParallel?: number
  writeBack?: boolean
  learnBaselines?: boolean
  /** Unload the Ollama models this constellation used (keep_alive:0) on return-to-self. */
  unloadModels?: boolean
}

export type NodeStatus = "done" | "drifted" | "failed" | "blocked" | "timeout" | "skipped" | "aborted"
export type NodeOutcome = {
  id: string
  status: NodeStatus
  band: string
  output: string | null
  attempts: number
  latencyMs: number
  badge: string | null
  model: string | null
  drift: DriftFinding[]
  error: string | null
}

export type ReturnToSelf = {
  abortedWorkers: number
  activeAfter: number
  releasedTasks: number
  lanesRebaselined: string[]
  modelsUnloaded: string[]
  resultsFile: string | null
  poolWrites: number
  ok: boolean
}

export type ConstellationStatus = "COMPLETE" | "ABORTED" | "FAILED" | "INVALID" | "BLOCKED"
export type ConstellationReport = {
  id: string
  goal: string
  status: ConstellationStatus
  specChecksum: string
  scopeChecksum: string
  order: string[]
  dispatchOrder: string[]
  nodes: NodeOutcome[]
  bands: BandStats[]
  audit: DriftAuditEntry[]
  returnToSelf: ReturnToSelf | null
  errors: string[]
  startedAtMs: number
  endedAtMs: number
  hold: "HOLD_VYRNA_UNSYNC"
  lattice_sync: false
  engine: "ts-port"
}

export type ExecResult = { ok: boolean; output: string; badge?: string | null; model?: string | null; error?: string | null }
export type NodeExecutor = (node: Required<Pick<ConstellationNode, "id" | "kind" | "prompt" | "lane" | "taskClass">> & ConstellationNode, prompt: string, signal: AbortSignal) => Promise<ExecResult>

export type MakerHooks = {
  release?: (ids: string[]) => number
  lanes?: () => { lanes: import("@/lib/brain-hemisphere/types").SigmaLaneState[]; base: Map<string, number> }
  rebaseline?: (ids: string[]) => string[]
  writeBack?: (node: ConstellationNode, output: string) => boolean
  unloadModel?: (model: string) => Promise<boolean>
  liveScope?: (id: string) => Partial<DriftScope> | null
}

export function topoOrder(nodes: ConstellationNode[]): string[] | null {
  const indeg = new Map(nodes.map((n) => [n.id, (n.deps ?? []).length]))
  const out = new Map(nodes.map((n) => [n.id, [] as string[]]))
  for (const n of nodes) for (const d of n.deps ?? []) out.get(d)?.push(n.id)
  const q = nodes.filter((n) => !(n.deps ?? []).length).map((n) => n.id)
  const order: string[] = []
  while (q.length) {
    const id = q.shift()!
    order.push(id)
    for (const c of out.get(id) ?? []) {
      indeg.set(c, indeg.get(c)! - 1)
      if (indeg.get(c) === 0) q.push(c)
    }
  }
  return order.length === nodes.length ? order : null
}

export function specChecksum(spec: ConstellationSpec): string {
  const nodes = [...spec.nodes]
    .map((n) => ({ ...n, deps: [...(n.deps ?? [])].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id))
  return createHash("sha256")
    .update(JSON.stringify({ goal: spec.goal ?? "", nodes, scope: scopeChecksum(spec.scope) }))
    .digest("hex")
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class ConstellationMaker {
  readonly running = new Map<string, { startedAtMs: number; goal: string }>()
  constructor(
    private executors: Record<string, NodeExecutor>,
    readonly antiDrift: AntiDriftMonitor,
    private hooks: MakerHooks = {},
    private storeDir: string | null = path.join(process.env.BRAIN_DATA_DIR?.trim() || path.join(process.cwd(), "data", "brain"), "constellations"),
    private graceMs = 1_500,
  ) {}

  validate(spec: ConstellationSpec): string[] {
    const errs: string[] = []
    const scope = normalizeScope({ goal: spec.goal ?? "", ...(spec.scope ?? {}) })
    const nodes = Array.isArray(spec?.nodes) ? spec.nodes : []
    if (!nodes.length) errs.push("no_nodes")
    if (nodes.length > scope.maxNodes) errs.push(`too_many_nodes:${nodes.length}>${scope.maxNodes}`)
    const ids = nodes.map((n) => String(n?.id ?? ""))
    const seen = new Set<string>()
    for (const id of ids) {
      if (!id.trim()) errs.push("blank_id")
      else if (seen.has(id)) errs.push(`duplicate_id:${id}`)
      seen.add(id)
    }
    for (const n of nodes) {
      for (const d of n.deps ?? []) if (!ids.includes(d)) errs.push(`missing_dep:${n.id}->${d}`)
      if ((n.deps ?? []).includes(n.id)) errs.push(`self_dep:${n.id}`)
      const k = n.kind ?? "brain.ask"
      if (!this.executors[k]) errs.push(`no_executor:${k}`)
    }
    if (!errs.some((e) => e.startsWith("missing_dep") || e.startsWith("self_dep")) && nodes.length && !topoOrder(nodes)) errs.push("cycle")
    return [...new Set(errs)]
  }

  async run(spec0: ConstellationSpec): Promise<ConstellationReport> {
    const spec: ConstellationSpec = { ...spec0, id: spec0.id || `cst-${randomUUID().slice(0, 8)}` }
    const cid = spec.id!
    const goal = spec.goal ?? ""
    const scope = normalizeScope({ goal, ...(spec.scope ?? {}) })
    const anchor = scopeChecksum(scope)
    const sChk = specChecksum(spec)
    const started = Date.now()
    const mk = (status: ConstellationStatus, errors: string[]): ConstellationReport => ({
      id: cid, goal, status, specChecksum: sChk, scopeChecksum: anchor, order: [], dispatchOrder: [], nodes: [], bands: [],
      audit: this.antiDrift.recent(200, cid), returnToSelf: null, errors, startedAtMs: started, endedAtMs: Date.now(),
      hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false, engine: "ts-port",
    })
    const errs = this.validate(spec)
    if (errs.length) return mk("INVALID", errs)
    const gov = this.antiDrift.governor(sChk)
    if (gov) {
      this.antiDrift.audit(cid, null, gov)
      return mk("BLOCKED", [gov.detail])
    }

    const nodes = spec.nodes.map((n) => ({
      ...n, kind: n.kind ?? "brain.ask", prompt: n.prompt ?? "", lane: n.lane ?? "build", taskClass: (n.taskClass ?? "BUILD").toUpperCase(),
      deps: n.deps ?? [], band: String(n.band ?? "594"),
    }))
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const dependents = new Map(nodes.map((n) => [n.id, [] as string[]]))
    for (const n of nodes) for (const d of n.deps) dependents.get(d)!.push(n.id)
    const indeg = new Map(nodes.map((n) => [n.id, n.deps.length]))
    const outcomes = new Map<string, NodeOutcome>()
    const dispatch: string[] = []
    const sched = new FrequencyPulseScheduler<string>()
    const live = new Map<string, { ctrl: AbortController; settled: boolean; p: Promise<NodeOutcome> }>()
    const leftIds: string[] = []
    /** raw executor promises — measured separately so an executor that ignores abort is visible */
    const execs: Array<{ settled: boolean; p: Promise<unknown> }> = []
    const models = new Set<string>()
    let steps = 0
    let status: ConstellationStatus = "COMPLETE"
    this.running.set(cid, { startedAtMs: started, goal })
    const audit = (nodeId: string | null, f: DriftFinding) => this.antiDrift.audit(cid, nodeId, f)
    const outcome = (id: string, status: NodeStatus, extra: Partial<NodeOutcome> = {}): NodeOutcome => ({
      id, status, band: byId.get(id)!.band, output: null, attempts: 0, latencyMs: 0, badge: null, model: null, drift: [], error: null, ...extra,
    })

    for (const n of nodes) if (!n.deps.length) sched.enqueue(n.id, parseBand(n.band))

    const finish = (o: NodeOutcome) => {
      outcomes.set(o.id, o)
      if (o.status === "done") {
        for (const c of dependents.get(o.id)!) {
          indeg.set(c, indeg.get(c)! - 1)
          if (indeg.get(c) === 0 && !outcomes.has(c)) sched.enqueue(c, parseBand(byId.get(c)!.band))
        }
      } else {
        const stack = [...dependents.get(o.id)!]
        while (stack.length) {
          const c = stack.shift()!
          if (outcomes.has(c)) continue
          outcomes.set(c, outcome(c, "skipped", { error: `upstream:${o.id}:${o.status}` }))
          sched.purge((x) => x === c)
          stack.push(...dependents.get(c)!)
        }
      }
    }

    const work = async (n: (typeof nodes)[number], signal: AbortSignal): Promise<NodeOutcome> => {
      const t0 = performance.now()
      const pre = this.antiDrift.preCheck(scope, n.kind, n.lane, n.target ?? null)
      if (pre) {
        audit(n.id, pre)
        return outcome(n.id, "blocked", { drift: [pre], error: pre.detail })
      }
      const ctx = n.deps.map((d) => outcomes.get(d)?.output).map((o, i) => (o ? `[${n.deps[i]}] ${o.slice(0, 600)}` : null)).filter(Boolean)
      let prompt = ctx.length ? `${n.prompt}\n\nUpstream results:\n${ctx.join("\n")}` : n.prompt
      const findings: DriftFinding[] = []
      const timeout = Math.max(1, n.timeoutMs ?? 30_000)
      const retries = Math.max(0, n.retries ?? 1)
      for (let attempt = 1; ; attempt++) {
        if (signal.aborted) return outcome(n.id, "aborted", { attempts: attempt - 1, drift: findings, error: "return_to_self_abort" })
        let timer: ReturnType<typeof setTimeout> | undefined
        const raw = this.executors[n.kind](n, prompt, signal)
        const ex = { settled: false, p: raw as Promise<unknown> }
        ex.p = raw.then(
          () => { ex.settled = true },
          () => { ex.settled = true },
        )
        execs.push(ex)
        const r = await Promise.race([
          raw.catch((e) => ({ ok: false, output: "", error: e instanceof Error ? e.message : String(e) }) as ExecResult),
          new Promise<null>((res) => (timer = setTimeout(() => res(null), timeout))),
          new Promise<"aborted">((res) => signal.addEventListener("abort", () => res("aborted"), { once: true })),
        ]).finally(() => clearTimeout(timer))
        const ms = performance.now() - t0
        if (r === "aborted") return outcome(n.id, "aborted", { attempts: attempt, latencyMs: ms, drift: findings, error: "return_to_self_abort" })
        if (r === null) return outcome(n.id, "timeout", { attempts: attempt, latencyMs: ms, drift: findings, error: `timeout_${timeout}ms` })
        if (r.model) models.add(r.model)
        if (!r.ok) return outcome(n.id, "failed", { attempts: attempt, latencyMs: ms, badge: r.badge ?? null, model: r.model ?? null, drift: findings, error: r.error ?? "executor_failed" })
        const v = this.antiDrift.checkOutput(scope, r.output, { mustInclude: n.mustInclude, mustNotInclude: n.mustNotInclude, maxChars: n.maxChars, baselineKey: n.baselineKey })
        for (const f of v.findings) audit(n.id, f)
        findings.push(...v.findings)
        if (v.action === "REPROMPT") {
          if (attempt <= retries) {
            await sleep(Math.min(500, phiBackoffMs(attempt - 1, 10)))
            prompt = `${prompt}\n\n${v.repromptHint ?? ""}`
            continue
          }
          return outcome(n.id, "drifted", { output: v.output, attempts: attempt, latencyMs: ms, badge: r.badge ?? null, model: r.model ?? null, drift: findings, error: "drift_persisted_after_reprompt" })
        }
        if (spec.learnBaselines && n.baselineKey && !this.antiDrift.hasBaseline(n.baselineKey)) this.antiDrift.acceptBaseline(n.baselineKey, v.output)
        return outcome(n.id, "done", { output: v.output, attempts: attempt, latencyMs: ms, badge: r.badge ?? null, model: r.model ?? null, drift: findings })
      }
    }

    const maxPar = Math.min(21, Math.max(1, Math.floor(spec.maxParallel ?? 3)))
    const completions: NodeOutcome[] = []
    let wake: (() => void) | null = null
    const signalDone = () => {
      const w = wake
      wake = null
      w?.()
    }

    while (outcomes.size < nodes.length) {
      const rw = this.antiDrift.runaway(scope, Date.now() - started, steps)
      if (rw) { audit(null, rw); status = "ABORTED"; break }
      const ls = this.hooks.liveScope?.(cid)
      const sc = ls ? this.antiDrift.verifyScope(anchor, { goal, ...ls }) : null
      if (sc) { audit(null, sc); status = "ABORTED"; break }
      while ([...live.values()].filter((x) => !x.settled).length < maxPar) {
        const nx = sched.next()
        if (!nx) break
        const n = byId.get(nx[1])!
        steps++
        dispatch.push(n.id)
        if (n.kind === "left.task") leftIds.push(n.id)
        const ctrl = new AbortController()
        const entry = { ctrl, settled: false, p: null as unknown as Promise<NodeOutcome> }
        entry.p = work(n, ctrl.signal)
          .catch((e) => outcome(n.id, "failed", { error: e instanceof Error ? e.message : String(e) }))
          .then((o) => {
            entry.settled = true
            completions.push(o)
            signalDone()
            return o
          })
        live.set(n.id, entry)
      }
      if (!completions.length && ![...live.values()].some((x) => !x.settled)) break
      if (!completions.length) {
        const remaining = Math.max(1, scope.maxRuntimeMs - (Date.now() - started))
        await Promise.race([new Promise<void>((r) => (wake = r)), sleep(Math.min(remaining, 250))])
        continue
      }
      while (completions.length) finish(completions.shift()!)
    }

    // ---------------- RETURN TO SELF ----------------
    const pending = [...live.entries()].filter(([, x]) => !x.settled)
    for (const [, x] of pending) x.ctrl.abort()
    await Promise.race([Promise.allSettled([...pending.map(([, x]) => x.p), ...execs.map((e) => e.p)]), sleep(this.graceMs)])
    const activeAfter = [...live.values()].filter((x) => !x.settled).length + execs.filter((e) => !e.settled).length
    for (const n of nodes) if (!outcomes.has(n.id)) outcomes.set(n.id, outcome(n.id, "aborted", { error: "return_to_self_cancel" }))
    const released = this.hooks.release?.(leftIds) ?? 0
    let rebased: string[] = []
    if (this.hooks.lanes && this.hooks.rebaseline) {
      const { lanes, base } = this.hooks.lanes()
      const lf = this.antiDrift.laneDrift(scope, lanes, base)
      for (const f of lf) audit(null, f)
      rebased = this.hooks.rebaseline(lf.map((f) => f.detail.split(" ")[0]))
    }
    const unloaded: string[] = []
    if (spec.unloadModels && this.hooks.unloadModel) for (const m of models) if (await this.hooks.unloadModel(m).catch(() => false)) unloaded.push(m)
    let poolWrites = 0
    if (status === "COMPLETE" && [...outcomes.values()].some((o) => o.status !== "done")) status = "FAILED"
    if (spec.writeBack && status === "COMPLETE" && this.hooks.writeBack)
      for (const n of nodes) {
        const o = outcomes.get(n.id)!
        if (o.output && this.hooks.writeBack(n, o.output)) poolWrites++
      }
    const report: ConstellationReport = {
      ...mk(status, []),
      order: topoOrder(nodes) ?? [],
      dispatchOrder: dispatch,
      nodes: nodes.map((n) => outcomes.get(n.id)!),
      bands: sched.stats(),
      returnToSelf: null,
    }
    let file: string | null = null
    if (this.storeDir) {
      try {
        fs.mkdirSync(this.storeDir, { recursive: true })
        file = path.join(this.storeDir, `${cid.replace(/[^A-Za-z0-9._-]/g, "_")}.json`)
      } catch {
        file = null
      }
    }
    report.returnToSelf = { abortedWorkers: pending.length, activeAfter, releasedTasks: released, lanesRebaselined: rebased, modelsUnloaded: unloaded, resultsFile: file, poolWrites, ok: activeAfter === 0 }
    report.audit = this.antiDrift.recent(200, cid)
    report.endedAtMs = Date.now()
    if (file) {
      try {
        const tmp = `${file}.tmp`
        fs.writeFileSync(tmp, JSON.stringify(report, null, 2), { mode: 0o600 })
        fs.renameSync(tmp, file)
      } catch {
        report.returnToSelf.resultsFile = null
      }
    }
    this.running.delete(cid)
    return report
  }

  listReports(limit = 20): Array<Pick<ConstellationReport, "id" | "goal" | "status" | "startedAtMs" | "endedAtMs"> & { returnToSelfOk: boolean | null }> {
    if (!this.storeDir || !fs.existsSync(this.storeDir)) return []
    return fs
      .readdirSync(this.storeDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        try {
          const r = JSON.parse(fs.readFileSync(path.join(this.storeDir!, f), "utf8")) as ConstellationReport
          return { id: r.id, goal: r.goal, status: r.status, startedAtMs: r.startedAtMs, endedAtMs: r.endedAtMs, returnToSelfOk: r.returnToSelf?.ok ?? null }
        } catch {
          return null
        }
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .slice(0, limit)
  }

  readReport(id: string): ConstellationReport | null {
    if (!this.storeDir) return null
    const f = path.join(this.storeDir, `${id.replace(/[^A-Za-z0-9._-]/g, "_")}.json`)
    try {
      return JSON.parse(fs.readFileSync(f, "utf8"))
    } catch {
      return null
    }
  }
}
