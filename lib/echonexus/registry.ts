/**
 * EchoNexus registries: MODEL_REGISTRY.yaml, NODE_REGISTRY.yaml (config/echonexus) merged with what the active
 * node actually reports. A model is "present" only when the live Ollama lists it; the YAML never asserts install.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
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

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : [])

export function loadModelRegistry(env?: Record<string, string | undefined>): ModelRegistry {
  const y = readYamlConfig("MODEL_REGISTRY.yaml", env) as Record<string, any>
  if (!y || typeof y !== "object" || !y.roles || !Array.isArray(y.models)) throw new Error("MODEL_REGISTRY.yaml: roles + models required")
  const roles = {} as Record<WorkerRole, RoleSpec>
  for (const r of WORKER_ROLES) {
    const s = y.roles[r] ?? {}
    roles[r] = { capability: String(s.capability ?? "text"), prefer: arr(s.prefer), ...(s.note ? { note: String(s.note) } : {}) }
  }
  return {
    version: Number(y.version ?? 1),
    active_node: String(y.active_node ?? ""),
    default_local: String(y.default_local ?? "huihui_ai/qwen3-abliterated:14b"),
    roles,
    models: (y.models as any[]).map((m) => ({
      name: String(m.name),
      family: m.family ? String(m.family) : undefined,
      roles: arr(m.roles).filter((r): r is WorkerRole => (WORKER_ROLES as readonly string[]).includes(r)),
      runtime: String(m.runtime ?? "ollama"),
      license_note: m.license_note ? String(m.license_note) : undefined,
    })),
    historical_roster: Array.isArray(y.historical_roster) ? y.historical_roster.map((h: any) => ({ name: String(h.name), role: String(h.role ?? "") })) : [],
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
