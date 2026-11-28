/**
 * Server-side heal-action registry (F3 residual / N3).
 *
 * The heal gate trusts the declared capabilities of a *resolved handler*, not the
 * client-supplied action name. A Commander token is skipped only when:
 *   1. the name resolves to a handler in this registry that is declared read-only
 *      (no fs write, no process spawn/kill, no network mutation, no config/state change);
 *   2. the proposal itself is compatible with that handler (no smuggled side effects);
 *   3. Governor mode flags still allow a read-only exemption (same conditions as
 *      lib/selfHealing/Governor.ts — BLACKFRAME_MODE=manual, or gatekeeper +
 *      REPLAY_APPROVED_ONLY, force a token).
 * Anything unknown, unregistered, or side-effecting requires a valid Commander token.
 * This module is declarative (no Node builtins) so it can be imported from tests
 * without dragging in node:crypto. It does not mint or verify tokens — that stays
 * in lib/security/commander-token.ts.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { canonicalHealAction } from "./Governor"

export const HEAL_SIDE_EFFECTS = [
  "fs_write",
  "process_spawn",
  "process_kill",
  "network_mutation",
  "config_change",
  "state_change",
] as const
export type HealSideEffect = (typeof HEAL_SIDE_EFFECTS)[number]

export type HealActionRegistration = {
  /** Stable server-side handler id. The gate binds to this, not the client verb. */
  id: string
  /** Canonical names that may resolve to this handler (after canonicalHealAction). */
  names: readonly string[]
  /** Declared side effects of this handler. Empty iff the handler is a pure read. */
  sideEffects: readonly HealSideEffect[]
  /** True only for genuine status / telemetry reads. */
  readOnly: boolean
}

/**
 * Small explicit allowlist of read-only heal handlers. Genuinely side-effecting
 * heal operations are intentionally *not* registered here — they always need a
 * Commander token (unknown / unregistered is deny-exemption, not a new verb).
 */
export const HEAL_ACTION_REGISTRY: readonly HealActionRegistration[] = [
  {
    id: "monitor.status_read",
    names: ["monitor", "status", "read", "inspect", "health", "analyze", "report", "log"],
    sideEffects: [],
    readOnly: true,
  },
]

const BY_NAME = new Map<string, HealActionRegistration>()
for (const h of HEAL_ACTION_REGISTRY) {
  if (!h.readOnly || h.sideEffects.length > 0) {
    throw new Error(`heal-actions: handler ${h.id} must be read-only with no declared side effects`)
  }
  for (const n of h.names) {
    const key = canonicalHealAction(n)
    if (BY_NAME.has(key)) throw new Error(`heal-actions: duplicate name ${key}`)
    BY_NAME.set(key, h)
  }
}

/** Proposal types that may accompany a read-only status-read handler. */
export const READ_ONLY_PROPOSAL_TYPES = [
  "status",
  "health",
  "monitor",
  "inspect",
  "telemetry",
  "report",
  "analysis",
  "log",
  "issue_detection",
  "read",
  "diagnose",
  "snapshot",
] as const

/** Proposal types that are themselves a mutation (never token-exempt). */
export const MUTATING_PROPOSAL_TYPES = [
  "patch",
  "repair",
  "heal",
  "apply",
  "restart",
  "exec",
  "command",
  "write",
  "config",
  "mutate",
  "restore",
  "rollback",
  "deploy",
  "install",
  "uninstall",
  "delete",
  "wipe",
  "spawn",
  "kill",
  "overwrite",
] as const

/** Top-level proposal keys that smuggle a side-effecting payload. */
const MUTATING_KEYS: ReadonlyArray<{ key: string; capability: HealSideEffect }> = [
  { key: "command", capability: "process_spawn" },
  { key: "cmd", capability: "process_spawn" },
  { key: "exec", capability: "process_spawn" },
  { key: "script", capability: "process_spawn" },
  { key: "spawn", capability: "process_spawn" },
  { key: "argv", capability: "process_spawn" },
  { key: "shell", capability: "process_spawn" },
  { key: "kill", capability: "process_kill" },
  { key: "pid", capability: "process_kill" },
  { key: "write", capability: "fs_write" },
  { key: "filesToWrite", capability: "fs_write" },
  { key: "fsWrite", capability: "fs_write" },
  { key: "applyPatch", capability: "fs_write" },
  { key: "patchBody", capability: "fs_write" },
  { key: "configChange", capability: "config_change" },
  { key: "stateChange", capability: "state_change" },
  { key: "heal", capability: "state_change" },
  { key: "restart", capability: "process_spawn" },
  { key: "network", capability: "network_mutation" },
  { key: "request", capability: "network_mutation" },
]

const ACTION_FIELDS = ["action", "recommendation", "op", "operation", "verb"] as const

const VERB_PATTERNS: ReadonlyArray<{ capability: HealSideEffect; re: RegExp }> = [
  { capability: "fs_write", re: /\b(write|overwrite|unlink|rmdir|mkdir|truncate|save[-_ ]file|chmod|chown|fs\.write|rm\s+-rf)\b/i },
  { capability: "process_spawn", re: /\b(spawn|exec|fork|launch|restart|popen|child_process)\b/i },
  { capability: "process_kill", re: /\b(kill|terminate|sigkill|sigterm)\b/i },
  { capability: "network_mutation", re: /\b(http\s*(post|put|patch|delete)|exfil|webhook|upload)\b/i },
  { capability: "config_change", re: /\b(setenv|unsetenv|retune|set[-_ ]?lane|overwrite-config|sysctl)\b/i },
  { capability: "state_change", re: /\b(heal|apply|mutate|wipe|purge|drop|delete|enable|disable)\b/i },
]

export type ResolvedHealAction = {
  /** Handler the client-supplied name mapped to, if any. */
  named: HealActionRegistration | null
  /**
   * Handler the gate actually trusts. Null when the name is unknown or the
   * proposal is not compatible with the named read-only handler.
   */
  handler: HealActionRegistration | null
  capabilities: HealSideEffect[]
  tokenExempt: boolean
  reason: string
}

export function lookupHealHandler(action: string): HealActionRegistration | null {
  return BY_NAME.get(canonicalHealAction(action)) ?? null
}

function present(v: unknown): boolean {
  if (v == null) return false
  if (typeof v === "string") return v.trim().length > 0
  if (Array.isArray(v)) return v.length > 0
  if (typeof v === "object") return Object.keys(v as object).length > 0
  if (typeof v === "boolean") return v
  return true
}

function addCap(into: Set<HealSideEffect>, cap: HealSideEffect) {
  into.add(cap)
}

function inferFromText(text: string, into: Set<HealSideEffect>) {
  for (const { capability, re } of VERB_PATTERNS) {
    if (re.test(text)) addCap(into, capability)
  }
}

/** Infer side effects from the proposal body only — never from the client verb. */
export function inferProposalCapabilities(proposal: unknown): HealSideEffect[] {
  const into = new Set<HealSideEffect>()
  if (proposal == null || typeof proposal !== "object" || Array.isArray(proposal)) return []
  const p = proposal as Record<string, unknown>

  const typ = typeof p.type === "string" ? canonicalHealAction(p.type) : ""
  if ((MUTATING_PROPOSAL_TYPES as readonly string[]).includes(typ)) addCap(into, typ === "write" || typ === "overwrite" ? "fs_write" : typ === "kill" ? "process_kill" : typ === "restart" || typ === "exec" || typ === "spawn" || typ === "command" ? "process_spawn" : typ === "config" ? "config_change" : "state_change")

  for (const { key, capability } of MUTATING_KEYS) {
    if (present(p[key])) addCap(into, capability)
  }

  for (const field of ACTION_FIELDS) {
    const v = p[field]
    if (typeof v === "string" && v.trim()) inferFromText(v, into)
  }
  return HEAL_SIDE_EFFECTS.filter((c) => into.has(c))
}

function proposalActionName(proposal: unknown): string | null {
  if (proposal == null || typeof proposal !== "object" || Array.isArray(proposal)) return null
  const p = proposal as Record<string, unknown>
  for (const field of ACTION_FIELDS) {
    const v = p[field]
    if (typeof v === "string" && v.trim()) return canonicalHealAction(v)
  }
  return null
}

function proposalType(proposal: unknown): string | null {
  if (proposal == null || typeof proposal !== "object" || Array.isArray(proposal)) return null
  const typ = (proposal as Record<string, unknown>).type
  return typeof typ === "string" && typ.trim() ? canonicalHealAction(typ) : null
}

/**
 * F3 residual (Heimdall c09557b verification, 2026-11-27): the read-only exemption is decided on
 * an ALLOWLISTED proposal SHAPE, not a denylist. Exact-case keys only; unknown, odd-case, or
 * nested keys (e.g. payload.command, Command) make the proposal incompatible → token required.
 *   top level : type, action, target, component, reason, notes, description, severity, id, issueId, analysis
 *   analysis  : one level, keys severity, notes, summary, confidence, findings — scalar values only
 * Every string value is also scanned for side-effect verbs.
 */
const RO_TOP_KEYS = new Set(["type", "action", "target", "component", "reason", "notes", "description", "severity", "id", "issueId", "analysis"])
const RO_ANALYSIS_KEYS = new Set(["severity", "notes", "summary", "confidence", "findings"])
const scalar = (v: unknown) => v === null || typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 2000)

export function readOnlyShapeViolation(proposal: unknown): string | null {
  if (proposal == null || typeof proposal !== "object" || Array.isArray(proposal)) return "not_object"
  const p = proposal as Record<string, unknown>
  const strings: string[] = []
  for (const [k, v] of Object.entries(p)) {
    if (!RO_TOP_KEYS.has(k)) return `unknown_key:${k}`
    if (k === "analysis") {
      if (v == null) continue
      if (typeof v !== "object" || Array.isArray(v)) return "analysis_not_object"
      for (const [ak, av] of Object.entries(v as Record<string, unknown>)) {
        if (!RO_ANALYSIS_KEYS.has(ak)) return `unknown_key:analysis.${ak}`
        if (!scalar(av)) return `nested_value:analysis.${ak}`
        if (typeof av === "string") strings.push(av)
      }
      continue
    }
    if (!scalar(v)) return `nested_value:${k}`
    if (typeof v === "string") strings.push(v)
  }
  const caps = new Set<HealSideEffect>()
  for (const t of strings) inferFromText(t, caps)
  if (caps.size) return `side_effect_text:${[...caps].join(",")}`
  return null
}

/**
 * A proposal is compatible with a read-only handler only when it has the allowlisted shape
 * (above), its type is on the read-only allowlist (or omitted), every action-like field is
 * empty or itself a registered read-only name, and no side-effect capabilities were inferred.
 */
export function proposalCompatibleWithReadOnly(proposal: unknown, capabilities: readonly HealSideEffect[]): boolean {
  if (capabilities.length > 0) return false
  if (readOnlyShapeViolation(proposal) !== null) return false
  const typ = proposalType(proposal)
  if (typ && !(READ_ONLY_PROPOSAL_TYPES as readonly string[]).includes(typ)) return false
  const p = proposal as Record<string, unknown>
  for (const field of ACTION_FIELDS) {
    const v = p[field]
    if (typeof v !== "string" || !v.trim()) continue
    const handler = lookupHealHandler(canonicalHealAction(v))
    // Sentences like "restart worker" do not canonicalise to a registered name.
    if (!handler || !handler.readOnly) return false
  }
  return true
}

/**
 * Same mode predicate the self-healing Governor uses for its low-risk exemption.
 * AutonomyGovernor also blocks BLACKFRAME_MODE=passive; Governor does not — we
 * follow Governor because that is what HealGate called before this change.
 */
export function modesAllowTokenExemption(): boolean {
  const replayApprovedOnly = process.env.REPLAY_APPROVED_ONLY === "true"
  const governorMode = process.env.GOVERNOR_MODE || "gatekeeper"
  const blackframeMode = process.env.BLACKFRAME_MODE || "autonomy"
  if (blackframeMode === "manual") return false
  if (blackframeMode === "autonomy" && governorMode === "gatekeeper" && replayApprovedOnly) return false
  return true
}

export function resolveHealAction(action: string, proposal: unknown): ResolvedHealAction {
  const named = lookupHealHandler(action)
  const capabilities = inferProposalCapabilities(proposal)
  const compatible = named?.readOnly === true && named.sideEffects.length === 0 && proposalCompatibleWithReadOnly(proposal, capabilities)

  if (compatible && named && modesAllowTokenExemption()) {
    return {
      named,
      handler: named,
      capabilities: [],
      tokenExempt: true,
      reason: "Read-only action",
    }
  }

  if (named && !compatible) {
    return {
      named,
      handler: null,
      capabilities,
      tokenExempt: false,
      reason: capabilities.length
        ? "side_effects_require_token"
        : "proposal_incompatible_with_readonly_handler",
    }
  }

  if (named && compatible && !modesAllowTokenExemption()) {
    return {
      named,
      handler: named,
      capabilities: [],
      tokenExempt: false,
      reason: "mode_requires_commander_token",
    }
  }

  return {
    named: named ?? null,
    handler: null,
    capabilities,
    tokenExempt: false,
    reason: named ? "handler_not_exempt" : "unknown_action",
  }
}
