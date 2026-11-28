/**
 * SHDL · C³-L lane definitions (Cognitive Channel Constraint Layer, spec §3 / §26).
 *
 * Lane ids are the SAME ids the brain-hemisphere RightHemisphere schedules on
 * (lib/brain-hemisphere/hemispheres.ts defaultLanes()), plus one `restricted` lane
 * from the spec diagram. C³-L does not create a second scheduler: it adds the
 * constraint metadata (purpose, allowed tools, allowed memory scopes, drift margin)
 * that the brain lanes did not carry.
 *
 * `rftlProfile` is a label only — RFTL (spec phase 5) is DESIGNED, not built.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type CognitiveLane = {
  id: string
  purpose: string
  /** Text the lane classifier compares incoming tasks against (lexical seed). */
  seed: string
  allowedTools: string[]
  allowedMemoryScopes: string[]
  systemConstraints: string[]
  /**
   * Drift is flagged when the lane's current drift exceeds its calibrated spread by more than this
   * margin (cosine-distance units). null → C³-L default for the bound embedder
   * (model embedder 0.10, local lexical embedder 0.06).
   */
  driftMargin: number | null
  /** Every action in this lane needs Commander approval (ΣC²-L rule R5). */
  restricted: boolean
  /** RFTL profile label (DESIGNED — no runtime effect yet). */
  rftlProfile: string
}

/** Tools the hub exposes to lanes. `model.local` = local Ollama fallback, `model.cloud` = lib/llm cloud providers. */
export const SHDL_TOOLS = [
  "brain.ask",
  "brain.teach",
  "brain.confirm",
  "brain.forget",
  "model.local",
  "model.cloud",
  "vault.read",
  "evidence.write",
  "nmap",
  "shodan",
  "censys",
  "threat-intel",
  "soundcheck",
  "web.fetch",
  "signalframe.bus",
] as const

const BASE_CONSTRAINTS = [
  "Answer only within this lane's purpose.",
  "Do not invent tool output, scan results, or credentials.",
  "Say plainly when you do not know.",
]

export const DEFAULT_LANES: CognitiveLane[] = [
  {
    id: "focus",
    purpose: "OO triage and sharp tasking",
    seed: "triage task priority ticket checklist next step plan focus todo deadline status blocker",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local"],
    allowedMemoryScopes: ["brain.pool:focus", "brain.pool:build"],
    systemConstraints: [...BASE_CONSTRAINTS, "Keep answers to concrete next actions."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "RESEARCH",
  },
  {
    id: "build",
    purpose: "Construct and patch software",
    seed: "code build compile patch bug fix test typescript kotlin function api error stack deploy git commit",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local", "model.cloud", "web.fetch"],
    allowedMemoryScopes: ["brain.pool:build", "brain.pool:focus"],
    systemConstraints: [...BASE_CONSTRAINTS, "Prefer minimal, tested changes."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "CODE",
  },
  {
    id: "empathy",
    purpose: "Communication tone and wording",
    seed: "tone wording message reply email polite rephrase feelings apology thank explain gently",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local", "model.cloud"],
    allowedMemoryScopes: ["brain.pool:empathy", "brain.pool:comms"],
    systemConstraints: [...BASE_CONSTRAINTS, "Do not send anything; drafting only."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "CREATIVE",
  },
  {
    id: "defense",
    purpose: "Cybersecurity analysis, guarding and hardening",
    seed: "security vulnerability cve exploit port scan nmap firewall malware threat hardening patch attack defense incident log",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local", "nmap", "shodan", "censys", "threat-intel", "vault.read", "evidence.write"],
    allowedMemoryScopes: ["brain.pool:defense", "evidence", "vault"],
    systemConstraints: [...BASE_CONSTRAINTS, "Stay on authorised scope; no unrelated speculation."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "FORENSIC",
  },
  {
    id: "creative",
    purpose: "Symbol and idea invention",
    seed: "idea design name logo concept brainstorm story symbol glyph invent creative sketch",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local", "model.cloud"],
    allowedMemoryScopes: ["brain.pool:creative"],
    systemConstraints: [...BASE_CONSTRAINTS, "Mark ideas as proposals, not facts."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "CREATIVE",
  },
  {
    id: "comms",
    purpose: "Operator bridge and messaging fabric",
    seed: "message relay bus mesh channel signalframe whispermesh operator bridge notify transport peer",
    allowedTools: ["brain.ask", "brain.teach", "brain.confirm", "model.local", "signalframe.bus"],
    allowedMemoryScopes: ["brain.pool:comms"],
    systemConstraints: [...BASE_CONSTRAINTS, "Never post externally without Commander approval."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "SAFE_IDLE",
  },
  {
    id: "crown",
    purpose: "Scheduler overview across lanes",
    seed: "overview summary status all lanes scheduler report roadmap architecture metrics dashboard",
    allowedTools: ["brain.ask", "brain.confirm", "model.local"],
    allowedMemoryScopes: ["brain.pool:*"],
    systemConstraints: [...BASE_CONSTRAINTS, "Summarise; do not act."],
    driftMargin: null,
    restricted: false,
    rftlProfile: "RESEARCH",
  },
  {
    id: "restricted",
    purpose: "Restricted lane: every action needs Commander approval",
    seed: "restricted sensitive classified credential secret key override destructive",
    allowedTools: ["brain.ask", "model.local"],
    allowedMemoryScopes: ["brain.pool:restricted"],
    systemConstraints: [...BASE_CONSTRAINTS, "Commander approval required for every action."],
    driftMargin: null,
    restricted: true,
    rftlProfile: "SAFE_IDLE",
  },
]

/** Memory scope an ask in `lane` reads: the brain pool partition for that lane. */
export function poolScope(lane: string): string {
  return `brain.pool:${lane}`
}

/** Scopes a wildcard never covers — they must be listed explicitly (F11: crown's brain.pool:* ≠ restricted). */
export const WILDCARD_EXCLUDED_SCOPES = ["brain.pool:restricted"] as const

export function scopeAllowed(lane: CognitiveLane, scope: string): boolean {
  if (lane.allowedMemoryScopes.includes(scope)) return true
  if ((WILDCARD_EXCLUDED_SCOPES as readonly string[]).includes(scope)) return false
  return lane.allowedMemoryScopes.includes("brain.pool:*") && scope.startsWith("brain.pool:")
}
