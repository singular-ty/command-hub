/**
 * Local model registry — single source of truth for Command Hub.
 *
 * `lib/models/registry.json` is the catalog. Heimdall's loadModelRegistry() maps the routing
 * block in that file; `config/echonexus/MODEL_REGISTRY.yaml` is a generated view, not a second roster.
 * Installed state comes only from a live Ollama `GET {OLLAMA_HOST}/api/tags`. If that call fails,
 * status is `unknown` and nothing is reported installed.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export const MODEL_ROLES = ["chat", "coder", "vision", "embedding", "stt", "tts", "image"] as const
export const VRAM_FITS = ["fits", "tight", "offload", "no"] as const
export const CATALOG_STATUSES = ["RUNNABLE", "PARTIAL", "PLANNED", "REFERENCE", "EXTERNAL"] as const
export const MODEL_SOURCES = ["t1350u-historical", "g18-roster", "squad-2026-11-29", "unverified"] as const
export const FIT_BASES = ["estimated", "not-a-local-gpu-load", "unknown"] as const
export const ROUTING_ROLES = ["REASON", "CODE", "CHAT", "VISION", "AUDIO", "IMAGE", "TRAIN", "EMBED"] as const

export type ModelRole = (typeof MODEL_ROLES)[number]
export type VramFit = (typeof VRAM_FITS)[number]
export type CatalogStatus = (typeof CATALOG_STATUSES)[number]
export type ModelSource = (typeof MODEL_SOURCES)[number]
export type FitBasis = (typeof FIT_BASES)[number]
export type SupportsTools = boolean | "UNVERIFIED"
export type InstalledState = "installed" | "missing" | "unknown" | "not_applicable"

export interface ModelEntry {
  id: string
  name: string
  family: string
  role: ModelRole
  ollamaTag: string | null
  abliterated: boolean
  abliteratedTag: string | null
  params: string | null
  quant: string | null
  approxSizeGB: number | null
  vramFit: VramFit
  /** Every VRAM class here is estimated from the published file size, not measured on the G18. */
  fitBasis: FitBasis
  status: CatalogStatus
  source: ModelSource
  /** False is a measured or documented fact. UNVERIFIED means it was not checked. */
  supportsThinking: boolean | "UNVERIFIED"
  supportsTools: SupportsTools
  license: string
  runtime: string
  contextTokens: number | null
  badges: string[]
  notes: string
  recommended?: boolean
  /** Included in Heimdall's live roster (the G18 Ollama prefer-list). */
  heimdall?: boolean
  workerRoles?: string[]
  /** Prose role from the 2025 historical roster. */
  rosterRole?: string
  licenseNote?: string
  /** Present only when NEX recorded a run on the G18. Absent means not measured. */
  measured?: MeasuredBlock
}

/** One observed G18 run. tok/s and TTFT stay null when the tag was seen but not benched. */
export interface MeasuredBlock {
  gpuPercent: number
  tokPerSec: number | null
  ttftMs: number | null
  ctx: number | null
  measuredAt: string
  host: "G18"
  evidence: "OBSERVED@G18"
  note?: string
}

export interface RoleRoute {
  capability: string
  prefer: string[]
  note?: string
}

export interface RegistryFile {
  version: number
  activeNode: string
  defaultLocal: string
  hardware: { name: string; vramGB: number; ramGB: number }
  clients: Array<{ name: string; vendor: string; platform: string; api: string; note: string }>
  ollamaEnv: {
    docOnly: true
    OLLAMA_CONTEXT_LENGTH: string
    OLLAMA_FLASH_ATTENTION: string
    OLLAMA_KV_CACHE_TYPE: string
    note: string
  }
  voicePolicy: { avoid: Array<{ name: string; reason: string }> }
  recommendation: {
    primary: { id: string; ollamaTag: string; pull: string; why: string }
    inVramQuant: { ollamaTag: string; pull: string; why: string }
    inVramReasoning: { ollamaTag: string; pull: string; why: string }
    hermesDefault: { ollamaTag: string; why: string; docOnly: true }
  }
  routing: { roles: Record<string, RoleRoute> }
  /** Shared protocol for every `measured` block. Not applied as runtime config. */
  measurementSession: {
    source: "NEX"
    host: "G18"
    evidence: "OBSERVED@G18"
    ollama: "0.40.19"
    gpu: string
    outputTokens: 256
    ctx: 4096
    think: false
    runs: 3
    windowPt: string
  }
  models: ModelEntry[]
}

export interface OllamaStatus {
  reachable: boolean
  host: string
  error?: string
}

export interface ModelWithInstall extends ModelEntry {
  installed: InstalledState
  /** Set when installed is `unknown`. Never set when a tag was actually matched. */
  installError?: string
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

function fail(path: string, msg: string): never {
  throw new Error(`registry.json ${path}: ${msg}`)
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string" || !v.trim()) fail(path, "non-empty string required")
  return v
}

function strOrNull(v: unknown, path: string): string | null {
  if (v === null) return null
  if (typeof v !== "string") fail(path, "string or null required")
  return v
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, "boolean required")
  return v
}

function numOrNull(v: unknown, path: string): number | null {
  if (v === null) return null
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) fail(path, "non-negative number or null required")
  return v
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) fail(path, `one of ${allowed.join("|")}`)
  return v as T
}

function strList(v: unknown, path: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) fail(path, "string array required")
  return v as string[]
}

function validateMeasured(raw: unknown, path: string): MeasuredBlock {
  if (!isObj(raw)) fail(path, "object required")
  const gpu = raw.gpuPercent
  if (typeof gpu !== "number" || !Number.isFinite(gpu) || gpu < 0 || gpu > 100) fail(`${path}.gpuPercent`, "number 0–100 required")
  if (raw.host !== "G18") fail(`${path}.host`, 'must be "G18"')
  if (raw.evidence !== "OBSERVED@G18") fail(`${path}.evidence`, 'must be "OBSERVED@G18"')
  const block: MeasuredBlock = {
    gpuPercent: gpu,
    tokPerSec: numOrNull(raw.tokPerSec, `${path}.tokPerSec`),
    ttftMs: numOrNull(raw.ttftMs, `${path}.ttftMs`),
    ctx: numOrNull(raw.ctx, `${path}.ctx`),
    measuredAt: str(raw.measuredAt, `${path}.measuredAt`),
    host: "G18",
    evidence: "OBSERVED@G18",
  }
  if (raw.note !== undefined) block.note = str(raw.note, `${path}.note`)
  return block
}

function validateEntry(raw: unknown, index: number): ModelEntry {
  const p = `models[${index}]`
  if (!isObj(raw)) fail(p, "object required")
  const supportsTools = raw.supportsTools
  if (typeof supportsTools !== "boolean" && supportsTools !== "UNVERIFIED") fail(`${p}.supportsTools`, "boolean or UNVERIFIED")
  const entry: ModelEntry = {
    id: str(raw.id, `${p}.id`),
    name: str(raw.name, `${p}.name`),
    family: str(raw.family, `${p}.family`),
    role: oneOf(raw.role, MODEL_ROLES, `${p}.role`),
    ollamaTag: strOrNull(raw.ollamaTag, `${p}.ollamaTag`),
    abliterated: bool(raw.abliterated, `${p}.abliterated`),
    abliteratedTag: strOrNull(raw.abliteratedTag, `${p}.abliteratedTag`),
    params: strOrNull(raw.params, `${p}.params`),
    quant: strOrNull(raw.quant, `${p}.quant`),
    approxSizeGB: numOrNull(raw.approxSizeGB, `${p}.approxSizeGB`),
    vramFit: oneOf(raw.vramFit, VRAM_FITS, `${p}.vramFit`),
    fitBasis: oneOf(raw.fitBasis, FIT_BASES, `${p}.fitBasis`),
    status: oneOf(raw.status, CATALOG_STATUSES, `${p}.status`),
    source: oneOf(raw.source, MODEL_SOURCES, `${p}.source`),
    supportsThinking: raw.supportsThinking === "UNVERIFIED" ? "UNVERIFIED" : bool(raw.supportsThinking, `${p}.supportsThinking`),
    supportsTools: supportsTools as SupportsTools,
    license: str(raw.license, `${p}.license`),
    runtime: str(raw.runtime, `${p}.runtime`),
    contextTokens: numOrNull(raw.contextTokens, `${p}.contextTokens`),
    badges: strList(raw.badges, `${p}.badges`),
    notes: str(raw.notes, `${p}.notes`),
  }
  if (raw.recommended !== undefined) entry.recommended = bool(raw.recommended, `${p}.recommended`)
  if (raw.heimdall !== undefined) entry.heimdall = bool(raw.heimdall, `${p}.heimdall`)
  if (raw.workerRoles !== undefined) entry.workerRoles = strList(raw.workerRoles, `${p}.workerRoles`)
  if (raw.rosterRole !== undefined) entry.rosterRole = str(raw.rosterRole, `${p}.rosterRole`)
  if (raw.licenseNote !== undefined) entry.licenseNote = str(raw.licenseNote, `${p}.licenseNote`)
  if (raw.measured !== undefined) entry.measured = validateMeasured(raw.measured, `${p}.measured`)
  if (entry.heimdall && !entry.ollamaTag) fail(p, "heimdall entry needs an ollamaTag")
  if (entry.recommended && !entry.ollamaTag) fail(p, "recommended entry needs an ollamaTag")
  if (entry.source === "t1350u-historical" && !entry.rosterRole) fail(p, "historical entry needs rosterRole")
  return entry
}

export function validateRegistry(raw: unknown): RegistryFile {
  if (!isObj(raw)) fail("", "object required")
  if (!isObj(raw.hardware)) fail("hardware", "object required")
  if (!isObj(raw.routing) || !isObj(raw.routing.roles)) fail("routing.roles", "object required")
  if (!Array.isArray(raw.models)) fail("models", "array required")
  if (!isObj(raw.recommendation) || !isObj(raw.recommendation.primary)) fail("recommendation.primary", "object required")
  if (!isObj(raw.ollamaEnv) || raw.ollamaEnv.docOnly !== true) fail("ollamaEnv.docOnly", "must be true (env hints are documentation, not applied)")
  const models = raw.models.map((m, i) => validateEntry(m, i))
  const ids = new Set<string>()
  for (const m of models) {
    if (ids.has(m.id)) fail(`models id ${m.id}`, "duplicate id")
    ids.add(m.id)
  }
  const recommended = models.filter((m) => m.recommended)
  if (recommended.length !== 1) fail("models", "exactly one entry must have recommended true")
  const roles: Record<string, RoleRoute> = {}
  for (const role of ROUTING_ROLES) {
    const s = (raw.routing.roles as Record<string, unknown>)[role]
    if (!isObj(s)) fail(`routing.roles.${role}`, "object required")
    const route: RoleRoute = { capability: str(s.capability, `routing.roles.${role}.capability`), prefer: strList(s.prefer, `routing.roles.${role}.prefer`) }
    if (s.note !== undefined) route.note = str(s.note, `routing.roles.${role}.note`)
    roles[role] = route
  }
  const primaryTag = str((raw.recommendation.primary as Record<string, unknown>).ollamaTag, "recommendation.primary.ollamaTag")
  if (recommended[0].ollamaTag !== primaryTag) fail("recommendation.primary", "ollamaTag must match the recommended entry")
  const inVram = raw.recommendation.inVramQuant
  const reasoning = raw.recommendation.inVramReasoning
  const hermes = raw.recommendation.hermesDefault
  if (!isObj(inVram) || !isObj(reasoning) || !isObj(hermes) || hermes.docOnly !== true) fail("recommendation", "inVramQuant, inVramReasoning, and hermesDefault.docOnly true required")
  if (!isObj(raw.measurementSession)) fail("measurementSession", "object required")
  const session = raw.measurementSession
  if (session.source !== "NEX" || session.host !== "G18" || session.evidence !== "OBSERVED@G18") {
    fail("measurementSession", "source NEX, host G18, evidence OBSERVED@G18 required")
  }
  if (session.ollama !== "0.40.19" || session.outputTokens !== 256 || session.ctx !== 4096 || session.think !== false || session.runs !== 3) {
    fail("measurementSession", "ollama 0.40.19, 256 output tokens, ctx 4096, think off, 3 runs required")
  }
  return {
    version: typeof raw.version === "number" ? raw.version : fail("version", "number required"),
    activeNode: str(raw.activeNode, "activeNode"),
    defaultLocal: str(raw.defaultLocal, "defaultLocal"),
    hardware: {
      name: str(raw.hardware.name, "hardware.name"),
      vramGB: numOrNull(raw.hardware.vramGB, "hardware.vramGB") ?? fail("hardware.vramGB", "number required"),
      ramGB: numOrNull(raw.hardware.ramGB, "hardware.ramGB") ?? fail("hardware.ramGB", "number required"),
    },
    clients: Array.isArray(raw.clients)
      ? raw.clients.map((c, i) => {
          if (!isObj(c)) fail(`clients[${i}]`, "object required")
          return {
            name: str(c.name, `clients[${i}].name`),
            vendor: str(c.vendor, `clients[${i}].vendor`),
            platform: str(c.platform, `clients[${i}].platform`),
            api: str(c.api, `clients[${i}].api`),
            note: str(c.note, `clients[${i}].note`),
          }
        })
      : fail("clients", "array required"),
    ollamaEnv: {
      docOnly: true,
      OLLAMA_CONTEXT_LENGTH: str(raw.ollamaEnv.OLLAMA_CONTEXT_LENGTH, "ollamaEnv.OLLAMA_CONTEXT_LENGTH"),
      OLLAMA_FLASH_ATTENTION: str(raw.ollamaEnv.OLLAMA_FLASH_ATTENTION, "ollamaEnv.OLLAMA_FLASH_ATTENTION"),
      OLLAMA_KV_CACHE_TYPE: str(raw.ollamaEnv.OLLAMA_KV_CACHE_TYPE, "ollamaEnv.OLLAMA_KV_CACHE_TYPE"),
      note: str(raw.ollamaEnv.note, "ollamaEnv.note"),
    },
    voicePolicy: isObj(raw.voicePolicy) && Array.isArray(raw.voicePolicy.avoid)
      ? {
          avoid: raw.voicePolicy.avoid.map((a, i) => {
            if (!isObj(a)) fail(`voicePolicy.avoid[${i}]`, "object required")
            return { name: str(a.name, `voicePolicy.avoid[${i}].name`), reason: str(a.reason, `voicePolicy.avoid[${i}].reason`) }
          }),
        }
      : fail("voicePolicy.avoid", "array required"),
    recommendation: {
      primary: {
        id: str((raw.recommendation.primary as Record<string, unknown>).id, "recommendation.primary.id"),
        ollamaTag: primaryTag,
        pull: str((raw.recommendation.primary as Record<string, unknown>).pull, "recommendation.primary.pull"),
        why: str((raw.recommendation.primary as Record<string, unknown>).why, "recommendation.primary.why"),
      },
      inVramQuant: {
        ollamaTag: str(inVram.ollamaTag, "recommendation.inVramQuant.ollamaTag"),
        pull: str(inVram.pull, "recommendation.inVramQuant.pull"),
        why: str(inVram.why, "recommendation.inVramQuant.why"),
      },
      inVramReasoning: {
        ollamaTag: str(reasoning.ollamaTag, "recommendation.inVramReasoning.ollamaTag"),
        pull: str(reasoning.pull, "recommendation.inVramReasoning.pull"),
        why: str(reasoning.why, "recommendation.inVramReasoning.why"),
      },
      hermesDefault: {
        ollamaTag: str(hermes.ollamaTag, "recommendation.hermesDefault.ollamaTag"),
        why: str(hermes.why, "recommendation.hermesDefault.why"),
        docOnly: true,
      },
    },
    routing: { roles },
    measurementSession: {
      source: "NEX",
      host: "G18",
      evidence: "OBSERVED@G18",
      ollama: "0.40.19",
      gpu: str(session.gpu, "measurementSession.gpu"),
      outputTokens: 256,
      ctx: 4096,
      think: false,
      runs: 3,
      windowPt: str(session.windowPt, "measurementSession.windowPt"),
    },
    models,
  }
}

export function registryPath(env: Record<string, string | undefined> = process.env): string {
  const override = env.MODELS_REGISTRY_PATH?.trim()
  return override ? path.resolve(override) : path.join(process.cwd(), "lib", "models", "registry.json")
}

export function loadRegistry(env: Record<string, string | undefined> = process.env): RegistryFile {
  const file = registryPath(env)
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (e) {
    throw new Error(`registry.json unreadable at ${file}: ${e instanceof Error ? e.message : String(e)}`)
  }
  return validateRegistry(parsed)
}

/**
 * Ollama's OLLAMA_HOST is often `host:port` with no scheme. The hub also accepts
 * OLLAMA_BASE_URL / LOCAL_LLM_BASE_URL. Nothing here is hardcoded to a machine.
 */
export function resolveOllamaHost(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.OLLAMA_HOST || env.OLLAMA_BASE_URL || env.LOCAL_LLM_BASE_URL || "127.0.0.1:11434").trim()
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`
  return withScheme.replace(/\/+$/, "")
}

/** Drop one trailing `:latest`. `mistral:7b` does not match `mistral` or `mistral:latest`. */
export function normalizeOllamaTag(tag: string): string {
  const t = tag.trim()
  return t.endsWith(":latest") ? t.slice(0, -":latest".length) : t
}

/** Exact tag match, plus `:latest` on either side. Case-sensitive. */
export function tagsMatch(installed: string, wanted: string): boolean {
  if (!installed.trim() || !wanted.trim()) return false
  return normalizeOllamaTag(installed) === normalizeOllamaTag(wanted)
}

export interface TagsProbe {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  env?: Record<string, string | undefined>
}

/** Live `GET {host}/api/tags`. Unreachable ⇒ reachable false and error set. Never invents tags. */
export async function probeOllamaTags(opts: TagsProbe = {}): Promise<OllamaStatus & { tags: string[] }> {
  const host = resolveOllamaHost(opts.env)
  const fetchImpl = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? 4000
  try {
    const res = await fetchImpl(`${host}/api/tags`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" })
    if (!res.ok) return { reachable: false, host, error: `HTTP ${res.status}`, tags: [] }
    const body = (await res.json()) as { models?: Array<{ name?: string }> }
    const tags = Array.isArray(body?.models) ? body.models.map((m) => (typeof m?.name === "string" ? m.name : "")).filter(Boolean) : []
    return { reachable: true, host, tags }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { reachable: false, host, error: msg.slice(0, 300), tags: [] }
  }
}

export async function getInstalledStatus(opts: TagsProbe & { registry?: RegistryFile } = {}): Promise<{ ollama: OllamaStatus; models: ModelWithInstall[] }> {
  const registry = opts.registry ?? loadRegistry(opts.env)
  const probe = await probeOllamaTags(opts)
  const ollama: OllamaStatus = { reachable: probe.reachable, host: probe.host, ...(probe.error ? { error: probe.error } : {}) }
  const models = registry.models.map((entry) => {
    if (!entry.ollamaTag) return { ...entry, installed: "not_applicable" as const }
    if (!probe.reachable) return { ...entry, installed: "unknown" as const, installError: probe.error ?? "ollama unreachable" }
    const hit = probe.tags.some((tag) => tagsMatch(tag, entry.ollamaTag as string))
    return { ...entry, installed: hit ? ("installed" as const) : ("missing" as const) }
  })
  return { ollama, models }
}
