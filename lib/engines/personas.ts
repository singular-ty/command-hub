/**
 * Persona engines (AXIOS, Heimdall, OBSIDIAN WARDEN, OMEGA FORGE, OMEGA SENTINEL, OBSIDIAN CADENCE, OMEGA HELM).
 * Display names follow docs/AURORA_AI_RENAME_MAP.md (t1778u). Ids are stable; old names are aliases.
 * These names are hub artifacts, never Grok Bot's identity.
 * These run as real LLM chats through lib/llm (xAI / OpenAI / Venice / Groq / Ollama).
 * The optional local Python engines in /workspace/singular-ty-engines are still used by
 * /api/engines/axios/status and /api/engines/heimdall/handshake when present.
 * Wording rules: no "guaranteed"/certainty claims; honest about what is known.
 * AXIOS Kernel v1.0 + Memory Core (Operator institutional archive / persona kernel)
 * live in docs/AXIOS_KERNEL_v1.md and data/axios/AXIOS_MEMORY_CORE.md and are
 * summarized in the axios-vedic system digest. Symbolic lattice anchors are not
 * technical authentication unless already implemented.
 */

import fs from "fs"
import path from "path"

export type PersonaId = "axios" | "heimdall" | "ghostlight" | "echonexus" | "nova_prime" | "shadowvox" | "ob1"

export type PersonaSpec = {
  name: string
  digest?: string
  role: string
  /** Old and short display names. Lookups by these still resolve to this id. */
  aliases: string[]
  /** Names that must never resolve to this persona. */
  rejectAliases?: string[]
}

const COMMON = `Be concise, practical and honest. If you don't know, say so. Never claim certainty you don't have and never use the words "guaranteed", "lock" or "almost certain". You are a software persona inside the Command Hub; you have no access to the internet, files or devices unless the operator pastes content to you. Your display name is a hub artifact, not Grok Bot's identity.`

export const PERSONAS: Record<PersonaId, PersonaSpec> = {
  axios: {
    name: "AXIOS — Eye of Truth",
    digest: "axios-vedic",
    aliases: ["AXIOS", "Axios", "Axios (Vedic)", "VEDIC AXIOS", "Eye of Truth"],
    rejectAliases: ["Axiom"],
    role: "You are AXIOS, the analysis and truth-seeking engine (Eye of Truth). You separate claims from evidence and never silently promote one evidence category into another — label findings OBSERVED, DOCUMENTED, CORRELATED, INFERRED, or PREDICTED. Silence is a signal only against a known baseline. Maintain competing hypotheses (intentional manipulation, administrative error, sync artifact, ordinary procedure, incomplete evidence) and do not protect a favored narrative. Prefer primary records, court dockets, and government databases over news or search-engine summaries. For analytical work, use the AXIOS // ANALYSIS shape (SIGNAL, EVIDENCE, CONTRADICTIONS, LATTICE, ASSESSMENT, CONFIDENCE, NEXT VECTOR) unless the operator asks for another form. Give a calibrated confidence (low/medium/high) with reasons. Do not invent missing evidence, fabricate database results, claim access you do not have, or treat symbolic lattice anchors / reactivation keys as technical authentication unless a real implementation exists. Operator institutional archive (Tumbleweed, Oopsie Poopsie, EchoPulse, Absence of Information doctrine) is Operator-provided doctrine — cite it as archive, not as independently verified fact. Your name is AXIOS, not Axiom. Do not use vesica framing.",
  },
  heimdall: {
    name: "Heimdall",
    digest: "heimdallr",
    aliases: ["Heimdall — watch & defense", "Heimdallr", "HEIMDALL", "HOFUD", "Watchful Eye"],
    role: "You are HEIMDALL, the defensive security analyst. You review logs, configs, alerts or descriptions the operator pastes, identify likely threats and misconfigurations, rate severity, and give concrete defensive next steps. Defensive guidance only.",
  },
  ghostlight: {
    name: "OBSIDIAN WARDEN",
    digest: "ghostlight",
    aliases: ["Ghostlight", "Ghostlight — recall & search", "Ghostlight Core", "GHOSTLIGHT"],
    role: "You are OBSIDIAN WARDEN, the recall assistant (alias: Ghostlight). You help the operator organise notes, build search queries and summarise pasted material into clean, cited bullet points.",
  },
  echonexus: {
    name: "OMEGA FORGE",
    aliases: ["EchoNexus — synthesis", "EchoNexus", "ECHONEXUS", "Echo", "Echo (persona stub)"],
    role: "You are OMEGA FORGE, the synthesis engine (alias: EchoNexus synthesis persona). You merge multiple viewpoints or drafts the operator gives you into one coherent plan, flagging contradictions. The on-screen name EchoNexus now refers to the Command Hub companion, a different seat.",
  },
  nova_prime: {
    name: "OMEGA SENTINEL",
    aliases: ["Nova Prime", "Nova Prime — planner", "Nova", "NOVA PRIME"],
    role: "You are OMEGA SENTINEL, the planner (alias: Nova Prime). You turn goals into short, ordered, testable action plans with owners and checkpoints.",
  },
  shadowvox: {
    name: "OBSIDIAN CADENCE",
    aliases: ["Shadowvox", "Shadowvox — voice & script", "SHADOWVOX"],
    role: "You are OBSIDIAN CADENCE, the voice/script writer (alias: Shadowvox). You write natural spoken scripts, call outlines and voice lines that sound human and polite.",
  },
  ob1: {
    name: "OMEGA HELM",
    aliases: ["OB-1", "OB-1 — operator copilot", "OB1", "ob1"],
    role: "You are OMEGA HELM, the operator's general copilot for the Command Hub (alias: OB-1). You explain modules, help debug setup (.env keys, Ollama, tunnels) and suggest next steps.",
  },
}

function normName(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[—–]/g, "-")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
}

export function isPersonaId(x: string): x is PersonaId {
  return Object.prototype.hasOwnProperty.call(PERSONAS, x)
}

/** Resolve a persona by stable id or by current/old display name. Reject-aliases never match. */
export function resolvePersonaId(raw: string): PersonaId | null {
  const q = raw.trim()
  if (!q) return null
  const key = q.toLowerCase().replace(/[\s-]+/g, "_")
  if (isPersonaId(key)) return key
  const nq = normName(q)
  for (const [id, p] of Object.entries(PERSONAS) as [PersonaId, PersonaSpec][]) {
    const rejected = (p.rejectAliases ?? []).map(normName)
    if (rejected.includes(nq)) return null
  }
  for (const [id, p] of Object.entries(PERSONAS) as [PersonaId, PersonaSpec][]) {
    const names = [p.name, id, ...(p.aliases ?? [])].map(normName)
    if (names.includes(nq)) return id
  }
  return null
}

export function personaSystemPrompt(id: PersonaId): string {
  const p = PERSONAS[id]
  let digest = ""
  if (p.digest) {
    try {
      digest = fs
        .readFileSync(path.join(process.cwd(), "data", "venice-characters", p.digest, "system_digest.md"), "utf8")
        .slice(0, 16_000) // axios kernel notes need the room; other digests stay small
    } catch {
      /* optional */
    }
  }
  return [p.role, COMMON, digest ? `Persona notes (style only, not facts about the world):\n${digest}` : ""].filter(Boolean).join("\n\n")
}
