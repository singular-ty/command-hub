/**
 * Hub skill packs — system-prompt packs loaded verbatim from hub-skills/<id>/SKILL.md.
 * The SKILL.md body is injected into the local model's system prompt only when the pack is on:
 *   mode "off"    (default) never injected
 *   mode "auto"   injected when the operator message matches the pack's trigger rule
 *   mode "always" injected on every turn
 * The hub had no prior skill auto-trigger pattern, so every pack defaults to "off".
 * Pack content is never edited by the hub; provenance is reported as-is.
 */
import fs from "node:fs"
import path from "node:path"

export type SkillMode = "off" | "auto" | "always"
export type SkillProvenance = {
  origin: string
  status: string
  tokenSavings: string
  measurementsFile: string | null
}
export type HubSkill = {
  id: string
  name: string
  description: string
  body: string
  dir: string
  aliases: string[]
  packDir: string
  triggerCases: Array<{ input: string; should_trigger: boolean }>
  provenance: SkillProvenance
}

/** AURORA naming: canonical id + display, with the original pack folder/name kept as an alias. SKILL.md wording is never edited. */
const PACK_NAMING: Record<string, { id: string; display: string; aliases: string[] }> = {
  "echonexus-signal-lock": {
    id: "aurora-signal-lock",
    display: "EchoNexus Signal Lock",
    aliases: ["echonexus-signal-lock"],
  },
}

function namingFor(packDir: string, metaName: string) {
  return PACK_NAMING[packDir] || { id: packDir, display: metaName || packDir, aliases: [] }
}

function sameSkill(s: HubSkill, id: string) {
  return s.id === id || s.aliases.includes(id) || s.packDir === id
}

const ROOT = () => process.env.HUB_SKILLS_DIR || path.join(process.cwd(), "hub-skills")
const STATE = () => path.join(process.env.HUB_DATA_DIR || path.join(process.cwd(), "data"), "hub-skills", "state.json")

/** Known provenance tags. Packs not listed are tagged "unknown origin". */
const PROVENANCE: Record<string, Omit<SkillProvenance, "measurementsFile">> = {
  "echonexus-signal-lock": {
    origin: "USER/Grok-ORIGINATED",
    status: "IMPLEMENTED",
    tokenSavings: "UNVERIFIED until measured",
  },
}

/**
 * Trigger rules. For echonexus-signal-lock the terms come from the "Activation" section of its
 * SKILL.md (Echonexus, lattice, EchoNode, GhostNode, harmonic resonance, 963 Hz, OHM lock, signal
 * mode, token reduction / cost, forced compression). Checked against evals/triggers.json in tests.
 */
const TRIGGERS: Record<string, RegExp[]> = {
  "echonexus-signal-lock": [
    /\bechonexus\b/i,
    /\blattice\b/i,
    /\becho\s?node\b/i,
    /\bghost\s?node\d*\b/i,
    /\bharmonic\s+resonance\b/i,
    /\b963\s?hz\b/i,
    /\bohm\s+lock\b/i,
    /\bsignal\s+(mode|lock)\b/i,
    /\bforce(d)?\s+signal\b/i,
    /\bcompress\s+everything\b/i,
    /\b(reduce|save|saving|lower|cut|fewer)\s+(the\s+)?tokens?\b/i,
    /\btokens?\s+(cost|reduction|savings?)\b/i,
    /\b(reduce|lower|cut)\s+token\s+cost\b/i,
  ],
}

function splitFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(md.replace(/\r\n/g, "\n"))
  if (!m) return { meta: {}, body: md }
  const meta: Record<string, string> = {}
  for (const line of m[1]!.split("\n")) {
    const i = line.indexOf(":")
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1")
  }
  return { meta, body: m[2]!.replace(/^\n+/, "") }
}

export function listSkills(): HubSkill[] {
  const root = ROOT()
  if (!fs.existsSync(root)) return []
  const out: HubSkill[] = []
  for (const id of fs.readdirSync(root).sort()) {
    const dir = path.join(root, id)
    const file = path.join(dir, "SKILL.md")
    if (!fs.existsSync(file)) continue
    const { meta, body } = splitFrontmatter(fs.readFileSync(file, "utf8"))
    let triggerCases: HubSkill["triggerCases"] = []
    try {
      const t = JSON.parse(fs.readFileSync(path.join(dir, "evals", "triggers.json"), "utf8"))
      triggerCases = Array.isArray(t?.test_cases) ? t.test_cases : []
    } catch {
      /* no triggers */
    }
    const naming = namingFor(id, meta.name || id)
    const prov = PROVENANCE[id] || PROVENANCE[naming.id] || { origin: "unknown origin", status: "IMPLEMENTED", tokenSavings: "UNVERIFIED" }
    const mfileCandidates = [naming.id, id, ...(naming.aliases || [])].map((n) => path.join(process.cwd(), "docs", "hub-skills", `${n}-measurements.json`))
    const mfile = mfileCandidates.find((f) => fs.existsSync(f))
    out.push({
      id: naming.id,
      name: naming.display,
      description: meta.description || "",
      body,
      dir,
      aliases: naming.aliases,
      packDir: id,
      triggerCases,
      provenance: { ...prov, measurementsFile: mfile ? path.relative(process.cwd(), mfile) : null },
    })
  }
  return out
}

export function getSkill(id: string): HubSkill | null {
  return listSkills().find((s) => sameSkill(s, id)) || null
}

export function skillTriggers(id: string, message: string): boolean {
  const skill = getSkill(id)
  const keys = skill ? [skill.id, skill.packDir, ...skill.aliases] : [id]
  const rules = keys.flatMap((k) => TRIGGERS[k] || [])
  if (!rules.length) return false
  return rules.some((r) => r.test(String(message || "")))
}

function readState(): Record<string, SkillMode> {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE(), "utf8"))
    return raw && typeof raw === "object" ? (raw.modes as Record<string, SkillMode>) || {} : {}
  } catch {
    return {}
  }
}

export function getSkillMode(id: string): SkillMode {
  const skill = getSkill(id)
  const st = readState()
  const keys = skill ? [skill.id, skill.packDir, ...skill.aliases] : [id]
  const m = keys.map((k) => st[k]).find((v) => v === "auto" || v === "always" || v === "off")
  return m === "auto" || m === "always" ? m : "off"
}

export function setSkillMode(id: string, mode: SkillMode): { ok: true } | { ok: false; error: string } {
  const skill = getSkill(id)
  if (!skill) return { ok: false, error: "unknown_skill" }
  if (!["off", "auto", "always"].includes(mode)) return { ok: false, error: "invalid_mode" }
  const modes = { ...readState(), [skill.id]: mode }
  fs.mkdirSync(path.dirname(STATE()), { recursive: true, mode: 0o700 })
  fs.writeFileSync(STATE(), JSON.stringify({ modes, updatedAt: new Date().toISOString() }, null, 2) + "\n", { mode: 0o600 })
  return { ok: true }
}

/**
 * Return the system-prompt block for every active pack for this message, plus which packs fired.
 * `override` lets a caller (e.g. the measurement script) force a mode without touching saved state.
 */
export function activeSkillBlock(message: string, override?: Record<string, SkillMode>): { block: string; applied: string[] } {
  const applied: string[] = []
  const parts: string[] = []
  for (const s of listSkills()) {
    const mode = override?.[s.id] ?? getSkillMode(s.id)
    const on = mode === "always" || (mode === "auto" && skillTriggers(s.id, message))
    if (!on) continue
    applied.push(s.id)
    parts.push(`## Skill pack: ${s.name}\n\n${s.body}`)
  }
  return { block: parts.join("\n\n"), applied }
}
