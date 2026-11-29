/**
 * EchoNexus Prime 42 hub add-ins (marketplace-style, one-click). Same model as the Harmonic add-ins:
 * built-in code switched on/off by local operator state (<echonexus data>/addins.json, mode 600) — nothing is
 * downloaded or executed. Disabled add-ins make their /api/echonexus actions return 403 addin_disabled.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { readJson, writeJson } from "./store"

export interface EchoAddin { id: string; name: string; description: string; requires: string[]; actions: string[]; files: string[]; status: "TESTED" }
export const ECHO_BUNDLE_ID = "echonexus-prime42"
export const ECHO_ADDINS: EchoAddin[] = [
  { id: "enx-heimdall", name: "Heimdall router", description: "One local-first router over GhostRelay + Harmonic gateway + GB-80 overflow ladder + pods, with role-based model picks from MODEL_REGISTRY.yaml.", requires: [], actions: ["enx.plan", "enx.call"], files: ["lib/echonexus/heimdall.ts", "lib/echonexus/registry.ts", "config/echonexus/MODEL_REGISTRY.yaml"], status: "TESTED" },
  { id: "enx-bridges", name: "MCP / GhostRelay bridge policy", description: "Default-deny bridge policy (MCP_POLICY.yaml) with single-use operator approvals and a SHA-256 hash-chained audit log.", requires: [], actions: ["enx.policy.check", "enx.policy.approve", "enx.policy.reject"], files: ["lib/echonexus/bridge-policy.ts", "config/echonexus/MCP_POLICY.yaml"], status: "TESTED" },
  { id: "enx-ghostroot", name: "GhostRoot knowledge search", description: "Read-only search across Ghostlight Vault, Obsidian vault, SIGIL2VEC, Harmonic spiral memory and the sigil registry, scores kept per source.", requires: [], actions: ["enx.search"], files: ["lib/echonexus/ghostroot.ts"], status: "TESTED" },
  { id: "enx-sigils", name: "SIGIL2VEC glyph registry", description: "Glyph entities with tags, relationships, embedding/geometry refs, semver and SHA-256 integrity. Register needs bridge approval.", requires: ["enx-bridges"], actions: ["enx.sigil.register", "enx.sigil.get"], files: ["lib/echonexus/sigil-registry.ts"], status: "TESTED" },
  { id: "enx-chain", name: "WhisperMesh inter-AI chain", description: "Planner → reasoner → verifier → synthesizer seats through Heimdall; every hop a sealed, parent-linked WhisperMesh envelope; archived to GhostRoot.", requires: ["enx-heimdall"], actions: ["enx.chain", "enx.envelope.verify"], files: ["lib/echonexus/chain.ts", "lib/echonexus/whispermesh-envelope.ts"], status: "TESTED" },
]
const BY_ID = new Map(ECHO_ADDINS.map((a) => [a.id, a]))
type State = Record<string, { enabled: boolean; at?: string }>

export function echoAddinState(env?: Record<string, string | undefined>): State {
  const s = readJson<State>("addins.json", {}, env)
  const out: State = {}
  for (const a of ECHO_ADDINS) out[a.id] = s[a.id] ?? { enabled: true }
  return out
}
export function isEchoAddinEnabled(id: string, env?: Record<string, string | undefined>): boolean {
  return echoAddinState(env)[id]?.enabled !== false
}
export function addinForEchoAction(action: string): EchoAddin | undefined {
  return ECHO_ADDINS.find((a) => a.actions.includes(action))
}
export function setEchoAddin(id: string, enabled: boolean, env?: Record<string, string | undefined>): { ok: boolean; changed: string[]; error?: string; blockedBy?: string[] } {
  const s = echoAddinState(env)
  const ids = id === ECHO_BUNDLE_ID ? ECHO_ADDINS.map((a) => a.id) : [id]
  if (!ids.every((x) => BY_ID.has(x))) return { ok: false, changed: [], error: "unknown_addin" }
  const changed: string[] = []
  if (enabled) {
    // install dependencies first
    const order: string[] = []
    const visit = (x: string) => {
      for (const r of BY_ID.get(x)!.requires) visit(r)
      if (!order.includes(x)) order.push(x)
    }
    ids.forEach(visit)
    for (const x of order) if (!s[x].enabled) { s[x] = { enabled: true, at: new Date().toISOString() }; changed.push(x) }
  } else {
    const blockedBy = ECHO_ADDINS.filter((a) => !ids.includes(a.id) && s[a.id].enabled && a.requires.some((r) => ids.includes(r))).map((a) => a.id)
    if (blockedBy.length) return { ok: false, changed: [], error: "required_by_enabled_addins", blockedBy }
    for (const x of ids) if (s[x].enabled) { s[x] = { enabled: false, at: new Date().toISOString() }; changed.push(x) }
  }
  writeJson("addins.json", s, env)
  return { ok: true, changed }
}
