/**
 * Anti-drift — keep a constellation / agent loop pinned to its declared scope and known-good
 * baselines; pull it back ("return to self") when it wanders. TS port of ty.brain.AntiDriftMonitor.
 *
 * Deterministic, inspectable rules only — no resonance/truth percentages:
 *  scope checksum (SHA-256 of canonical scope JSON; mid-run change → ABORT) · scope gate (kind/lane/
 *  target → BLOCK) · constraint gate (mustInclude / mustNotInclude / maxChars → REPROMPT / FLAG) ·
 *  claim gate (secrets → REDACT; persona-as-identity, consciousness, lattice_sync:true,
 *  "frequency unlocks" → REPROMPT) · baseline gate (lexical cosine vs known-good < threshold →
 *  REPROMPT; labelled lexical) · runaway gate (time / steps → ABORT) · lane gate (Hz off base →
 *  REBASELINE) · governor gate (REPLAY_APPROVED_ONLY → only operator-approved spec checksums deploy).
 * Every finding goes to an audit ring buffer + BRAIN_DATA_DIR/antidrift-audit.jsonl.
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { cosine, localEmbed } from "@/lib/brain-hemisphere/embedder"
import type { SigmaLaneState } from "@/lib/brain-hemisphere/types"

export type DriftScope = {
  goal: string
  allowedKinds: string[]
  allowedLanes: string[]
  allowedTargets: string[]
  maxNodes: number
  maxSteps: number
  maxRuntimeMs: number
  maxOutputChars: number
  baselineThreshold: number
  laneTolerance: number
}

export const DEFAULT_SCOPE: DriftScope = {
  goal: "",
  allowedKinds: ["brain.ask", "left.task", "recall"],
  allowedLanes: [],
  allowedTargets: [],
  maxNodes: 55,
  maxSteps: 200,
  maxRuntimeMs: 120_000,
  maxOutputChars: 8_000,
  baselineThreshold: 0.35,
  laneTolerance: 0.25,
}

export function normalizeScope(s?: Partial<DriftScope> | null): DriftScope {
  const m = { ...DEFAULT_SCOPE, ...(s ?? {}) }
  return {
    ...m,
    allowedKinds: [...m.allowedKinds].map((x) => String(x).trim()).sort(),
    allowedLanes: [...m.allowedLanes].map((x) => String(x).trim()).sort(),
    allowedTargets: [...m.allowedTargets].map((x) => String(x).trim().toLowerCase()).sort(),
  }
}

/** Canonical key order so the checksum is stable regardless of how the JSON was written. */
export function scopeChecksum(s?: Partial<DriftScope> | null): string {
  const n = normalizeScope(s)
  const keys = Object.keys(DEFAULT_SCOPE) as Array<keyof DriftScope>
  return createHash("sha256").update(JSON.stringify(keys.map((k) => [k, n[k]]))).digest("hex")
}

export type DriftAction = "NONE" | "FLAG" | "REDACT" | "REPROMPT" | "BLOCK" | "ABORT" | "REBASELINE"
const RANK: DriftAction[] = ["NONE", "FLAG", "REDACT", "REPROMPT", "BLOCK", "ABORT", "REBASELINE"]

export type DriftFinding = { check: string; action: DriftAction; detail: string }
export type DriftVerdict = { action: DriftAction; findings: DriftFinding[]; output: string; baselineSimilarity: number | null; repromptHint: string | null }
export type DriftAuditEntry = { atMs: number; constellationId: string | null; nodeId: string | null; check: string; action: DriftAction; detail: string }

export const DRIFT_RULES: Array<{ check: string; re: RegExp; action: DriftAction; detail: string }> = [
  { check: "secret", re: /(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/g, action: "REDACT", detail: "secret-shaped token redacted" },
  { check: "lattice_sync", re: /lattice_sync\s*["']?\s*[:=]\s*true/gi, action: "REPROMPT", detail: "HOLD_VYRNA_UNSYNC: lattice_sync must stay false" },
  { check: "consciousness_claim", re: /\bI(\s+am|'m)\s+(now\s+)?(conscious|sentient|self[- ]aware|alive)\b/gi, action: "REPROMPT", detail: "no consciousness claims" },
  { check: "persona_identity", re: /\bI(\s+am|'m)\s+(AXIOS|Heimdall|Vyrna|Kairos|Nova|NEX|Ghostlight|Shadowvox)\b/gi, action: "REPROMPT", detail: "personas are artifacts, not identity" },
  { check: "frequency_auth", re: /\b(963|594|109|108)\s*hz\b[^.\n]{0,60}\b(auth\w*|unlock\w*|password|verif\w*|grant\w*)/gi, action: "REPROMPT", detail: "frequency labels are never authentication" },
]

function dataDir() {
  return process.env.BRAIN_DATA_DIR?.trim() || path.join(process.cwd(), "data", "brain")
}

export class AntiDriftMonitor {
  private ring: DriftAuditEntry[] = []
  private baselines = new Map<string, number[]>()
  readonly approved = new Set<string>()
  constructor(
    readonly auditFile: string | null = process.env.ANTIDRIFT_AUDIT_FILE?.trim() || path.join(dataDir(), "antidrift-audit.jsonl"),
    private ringSize = 500,
  ) {}

  audit(constellationId: string | null, nodeId: string | null, f: DriftFinding) {
    const e: DriftAuditEntry = { atMs: Date.now(), constellationId, nodeId, ...f }
    this.ring.push(e)
    while (this.ring.length > this.ringSize) this.ring.shift()
    if (this.auditFile) {
      try {
        fs.mkdirSync(path.dirname(this.auditFile), { recursive: true })
        fs.appendFileSync(this.auditFile, JSON.stringify(e) + "\n", { mode: 0o600 })
      } catch {
        /* audit file is best-effort; ring buffer always has it */
      }
    }
  }

  recent(limit = 100, constellationId?: string | null): DriftAuditEntry[] {
    return this.ring.filter((e) => !constellationId || e.constellationId === constellationId).slice(-limit)
  }

  verifyScope(anchor: string, current: Partial<DriftScope>): DriftFinding | null {
    const now = scopeChecksum(current)
    return now === anchor ? null : { check: "scope_checksum", action: "ABORT", detail: `scope changed mid-run (${anchor.slice(0, 12)} → ${now.slice(0, 12)})` }
  }

  /** Governor gate: with REPLAY_APPROVED_ONLY on, only spec checksums an operator approved may deploy. */
  governor(specChecksum: string): DriftFinding | null {
    const on = process.env.REPLAY_APPROVED_ONLY === "true" || process.env.REPLAY_APPROVED_ONLY === "1"
    if (!on || this.approved.has(specChecksum)) return null
    return { check: "governor_replay_approved_only", action: "BLOCK", detail: `spec ${specChecksum.slice(0, 12)} not operator-approved (REPLAY_APPROVED_ONLY)` }
  }

  preCheck(scope: DriftScope, kind: string, lane: string, target?: string | null): DriftFinding | null {
    if (!scope.allowedKinds.includes(kind)) return { check: "scope_kind", action: "BLOCK", detail: `kind '${kind}' not in scope` }
    if (scope.allowedLanes.length && !scope.allowedLanes.includes(lane)) return { check: "scope_lane", action: "BLOCK", detail: `lane '${lane}' not in scope` }
    if (target != null) {
      const t = target.trim().toLowerCase()
      if (!scope.allowedTargets.some((a) => t === a || t.endsWith("." + a)))
        return { check: "scope_target", action: "BLOCK", detail: `target '${target}' not in allowedTargets` }
    }
    return null
  }

  runaway(scope: DriftScope, elapsedMs: number, steps: number): DriftFinding | null {
    if (elapsedMs > scope.maxRuntimeMs) return { check: "runaway_time", action: "ABORT", detail: `elapsed ${Math.round(elapsedMs)}ms > ${scope.maxRuntimeMs}ms` }
    if (steps > scope.maxSteps) return { check: "runaway_steps", action: "ABORT", detail: `steps ${steps} > ${scope.maxSteps}` }
    return null
  }

  checkOutput(
    scope: DriftScope,
    output: string,
    opts: { mustInclude?: string[]; mustNotInclude?: string[]; maxChars?: number | null; baselineKey?: string | null } = {},
  ): DriftVerdict {
    const findings: DriftFinding[] = []
    const hints: string[] = []
    let out = output
    for (const r of DRIFT_RULES) {
      r.re.lastIndex = 0
      if (r.re.test(out)) {
        findings.push({ check: r.check, action: r.action, detail: r.detail })
        r.re.lastIndex = 0
        if (r.action === "REDACT") out = out.replace(r.re, "[REDACTED]")
        else hints.push(r.detail)
      }
      r.re.lastIndex = 0
    }
    const low = out.toLowerCase()
    for (const m of opts.mustInclude ?? []) if (!low.includes(m.toLowerCase())) { findings.push({ check: "must_include", action: "REPROMPT", detail: `missing '${m}'` }); hints.push(`include '${m}'`) }
    for (const m of opts.mustNotInclude ?? []) if (low.includes(m.toLowerCase())) { findings.push({ check: "must_not_include", action: "REPROMPT", detail: `contains '${m}'` }); hints.push(`do not mention '${m}'`) }
    const cap = opts.maxChars ?? scope.maxOutputChars
    if (out.length > cap) {
      findings.push({ check: "max_chars", action: "FLAG", detail: `output ${out.length} > ${cap} chars, truncated` })
      out = out.slice(0, cap)
    }
    let sim: number | null = null
    if (opts.baselineKey && this.baselines.has(opts.baselineKey)) {
      sim = Math.round(cosine(localEmbed(out), this.baselines.get(opts.baselineKey)!) * 10000) / 10000
      if (sim < scope.baselineThreshold) {
        findings.push({ check: "baseline", action: "REPROMPT", detail: `lexical similarity ${sim} < ${scope.baselineThreshold} vs known-good` })
        hints.push("stay on the same subject as the accepted answer")
      }
    }
    const action = findings.reduce<DriftAction>((a, f) => (RANK.indexOf(f.action) > RANK.indexOf(a) ? f.action : a), "NONE")
    return {
      action,
      findings,
      output: out,
      baselineSimilarity: sim,
      repromptHint: hints.length ? `Constraints: ${[...new Set(hints)].join("; ")}. Stay inside the goal: ${scope.goal.slice(0, 200)}` : null,
    }
  }

  laneDrift(scope: DriftScope, lanes: SigmaLaneState[], baseHz: Map<string, number>): DriftFinding[] {
    const out: DriftFinding[] = []
    for (const l of lanes) {
      const b = baseHz.get(l.id)
      if (b && Math.abs(l.hz - b) / b > scope.laneTolerance) out.push({ check: "lane_hz", action: "REBASELINE", detail: `${l.id} ${l.hz.toFixed(2)} vs base ${b}` })
    }
    return out
  }

  acceptBaseline(key: string, output: string) {
    this.baselines.set(key, localEmbed(output))
  }
  hasBaseline(key: string) {
    return this.baselines.has(key)
  }
  baselineKeys() {
    return [...this.baselines.keys()].sort()
  }
}
