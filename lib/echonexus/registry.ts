/**
 * EchoNexus registries. Model routing comes from lib/models/registry.json (one roster).
 * NODE_REGISTRY.yaml stays in config/echonexus. A model is "present" only when the live Ollama lists it.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import { loadRegistry } from "@/lib/models/registry"
import { parseYamlLite, type YamlValue } from "./yaml-lite"

export const WORKER_ROLES = ["REASON", "CODE", "CHAT", "VISION", "AUDIO", "IMAGE", "TRAIN", "EMBED"] as const
export type WorkerRole = (typeof WORKER_ROLES)[number]

export interface RoleSpec { capability: string; prefer: string[]; note?: string }
export interface ModelEntry { name: string; family?: string; roles: WorkerRole[]; runtime: string; license_note?: string }
export interface ModelRegistry {
  version: number
  active_node: string
  default_local: string
  roles: Record<WorkerRole, RoleSpec>
  models: ModelEntry[]
  historical_roster: Array<{ name: string; role: string }>
}
export interface NodeEntry { id: string; label: string; role?: string; was?: string; status?: string; gpu?: string; ram_gb?: number; worker_roles?: WorkerRole[]; note?: string; [k: string]: unknown }
export interface NodeRegistry { version: number; active: NodeEntry[]; retired: NodeEntry[]; planned: NodeEntry[] }

export function configDir(env: Record<string, string | undefined> = process.env): string {
  return path.resolve(env.ECHONEXUS_CONFIG_DIR?.trim() || path.join(process.cwd(), "config", "echonexus"))
}

const cache = new Map<string, { mtimeMs: number; value: YamlValue }>()
export function readYamlConfig(file: string, env?: Record<string, string | undefined>): YamlValue {
  const p = path.join(configDir(env), file)
  const st = fs.statSync(p)
  const hit = cache.get(p)
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.value
  const value = parseYamlLite(fs.readFileSync(p, "utf8"))
  cache.set(p, { mtimeMs: st.mtimeMs, value })
  return value
}

/** Built from lib/models/registry.json. MODEL_REGISTRY.yaml is a view of the same routing block, not a second roster. */
export function loadModelRegistry(env?: Record<string, string | undefined>): ModelRegistry {
  const reg = loadRegistry(env)
  const roles = {} as Record<WorkerRole, RoleSpec>
  for (const r of WORKER_ROLES) {
    const s = reg.routing.roles[r]
    if (!s) throw new Error(`registry.json routing.roles.${r} required`)
    roles[r] = { capability: s.capability, prefer: [...s.prefer], ...(s.note ? { note: s.note } : {}) }
  }
  return {
    version: reg.version,
    active_node: reg.activeNode,
    default_local: reg.defaultLocal,
    roles,
    models: reg.models.filter((m) => m.heimdall).map((m) => ({
      name: String(m.ollamaTag),
      family: m.family,
      roles: (m.workerRoles ?? []).filter((role): role is WorkerRole => (WORKER_ROLES as readonly string[]).includes(role)),
      runtime: m.runtime,
      ...(m.licenseNote ? { license_note: m.licenseNote } : {}),
    })),
    historical_roster: reg.models.filter((m) => m.source === "t1350u-historical").map((m) => ({ name: m.name, role: m.rosterRole ?? "" })),
  }
}

export function loadNodeRegistry(env?: Record<string, string | undefined>): NodeRegistry {
  const y = readYamlConfig("NODE_REGISTRY.yaml", env) as Record<string, any>
  const list = (v: unknown) => (Array.isArray(v) ? (v as NodeEntry[]) : [])
  return { version: Number(y?.version ?? 1), active: list(y?.active), retired: list(y?.retired), planned: list(y?.planned) }
}

export function sameModel(a: string, b: string): boolean {
  const x = a.trim().toLowerCase()
  const y = b.trim().toLowerCase()
  return x === y || x === `${y}:latest` || y === `${x}:latest`
}

/** First preferred model for a role that the live node actually has (null when none is present). */
export function pickForRole(reg: ModelRegistry, role: WorkerRole, present: string[]): string | null {
  for (const want of reg.roles[role]?.prefer ?? []) {
    const hit = present.find((p) => sameModel(p, want))
    if (hit) return hit
  }
  return null
}

export interface LiveRoster {
  probedAt: string
  ollamaUp: boolean
  present: string[]
  models: Array<ModelEntry & { presence: "present" | "missing" }>
  unregistered: string[]
  roles: Array<{ role: WorkerRole; capability: string; pick: string | null; status: "RUNNABLE" | "MISSING" | "PLANNED" | "EXTERNAL"; note?: string }>
}

export function liveRoster(reg: ModelRegistry, probe: { up: boolean; models: string[] }, now = new Date()): LiveRoster {
  const present = probe.up ? probe.models : []
  const models = reg.models.map((m) => ({ ...m, presence: present.some((p) => sameModel(p, m.name)) ? ("present" as const) : ("missing" as const) }))
  const unregistered = present.filter((p) => !reg.models.some((m) => sameModel(p, m.name)))
  const roles = WORKER_ROLES.map((role) => {
    const spec = reg.roles[role]
    const pick = pickForRole(reg, role, present)
    // AUDIO is served by the voice/phone stack (Whisper STT / TTS providers), not by an Ollama chat model.
    const status: "RUNNABLE" | "MISSING" | "PLANNED" | "EXTERNAL" = pick ? "RUNNABLE" : role === "AUDIO" ? "EXTERNAL" : spec.prefer.length === 0 ? "PLANNED" : "MISSING"
    return { role, capability: spec.capability, pick, status, ...(spec.note ? { note: spec.note } : {}) }
  })
  return { probedAt: now.toISOString(), ollamaUp: probe.up, present, models, unregistered, roles }
}
