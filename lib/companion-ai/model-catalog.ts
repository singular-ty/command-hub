/**
 * Companion model registry = config/companion/MODEL_CATALOG.json (Nova's 2026-11-29 research picks + the GPT t1350u
 * historical roster), merged live with the EchoNexus MODEL_REGISTRY (GB-88). It extends that registry and duplicates
 * none of it. "Installed" comes from a real probe. EchoNexus GET /api/models is used when it exists; otherwise Ollama
 * /api/tags. Thinking support comes from Ollama /api/show capabilities when it can be read, else the catalog flag,
 * else unknown (and unknown means we never send `think`).
 */
import fs from "node:fs"
import path from "node:path"
import { loadModelRegistry, sameModel } from "@/lib/echonexus/registry"
import { loadRegistry } from "@/lib/models/registry"
import { ollamaHealth } from "./providers"

export interface CatalogEntry {
  tag: string | null
  label: string
  roles: string[]
  capabilities: string[]
  capsVerified: boolean
  sizeGB: number | null
  contextMax: string | null
  abliterated: boolean
  fitsVram: boolean | string | null
  runtime: "ollama" | "external"
  source: string
  control: string | null
  note: string | null
}
export interface CatalogRow extends CatalogEntry {
  sources: string[]
  installed: boolean
  pull: string | null
  thinking: boolean | null
}

let cached: { at: number; entries: CatalogEntry[] } | null = null
export function loadCatalog(): CatalogEntry[] {
  if (cached && Date.now() - cached.at < 60_000) return cached.entries
  let entries: CatalogEntry[] = []
  try {
    entries = (JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", "companion", "MODEL_CATALOG.json"), "utf8")) as { models: CatalogEntry[] }).models
  } catch {
    entries = []
  }
  try {
    const reg = loadModelRegistry()
    for (const m of reg.models) {
      const hit = entries.find((e) => e.tag && sameModel(e.tag, m.name))
      if (hit) {
        hit.roles = Array.from(new Set([...hit.roles, ...m.roles.map((r) => `enx:${r}`)]))
        hit.source = `${hit.source}+echonexus`
      } else
        entries.push({ tag: m.name, label: `${m.name} (EchoNexus registry)`, roles: m.roles.map((r) => `enx:${r}`), capabilities: m.roles.includes("VISION") ? ["vision"] : [], capsVerified: false, sizeGB: null, contextMax: null, abliterated: /abliterated/i.test(m.name), fitsVram: null, runtime: m.runtime === "ollama" ? "ollama" : "external", source: "echonexus", control: null, note: m.license_note ?? null })
    }
  } catch {
    /* EchoNexus registry missing/unparseable: catalog still works */
  }
  try {
    for (const m of loadRegistry().models) {
      if (m.source !== "unverified" || !m.ollamaTag) continue
      if (entries.some((e) => e.tag && sameModel(e.tag, m.ollamaTag as string))) continue
      entries.push({
        tag: m.ollamaTag,
        label: m.name,
        roles: [],
        capabilities: [],
        capsVerified: false,
        sizeGB: m.approxSizeGB,
        contextMax: null,
        abliterated: m.abliterated,
        fitsVram: null,
        runtime: "ollama",
        source: "unverified",
        control: null,
        note: m.notes,
      })
    }
  } catch {
    /* registry unread: catalog rows already loaded still show */
  }
  cached = { at: Date.now(), entries }
  return entries
}

// ---- live capabilities (Ollama /api/show) ----
const showCache = new Map<string, { at: number; caps: string[] | null }>()
export async function showCapabilities(model: string, ollamaUrl: string, fetchImpl: typeof fetch = fetch): Promise<string[] | null> {
  const c = showCache.get(model)
  if (c && Date.now() - c.at < 10 * 60_000) return c.caps
  let caps: string[] | null = null
  try {
    const r = await fetchImpl(`${ollamaUrl.replace(/\/$/, "")}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(4000) })
    if (r.ok) {
      const d = (await r.json()) as { capabilities?: unknown }
      caps = Array.isArray(d.capabilities) ? d.capabilities.map(String) : null
    }
  } catch {
    caps = null
  }
  showCache.set(model, { at: Date.now(), caps })
  return caps
}

/** true/false = known; null = unknown → caller must omit `think`. */
export async function thinkingSupport(model: string, ollamaUrl: string, fetchImpl?: typeof fetch): Promise<boolean | null> {
  const live = await showCapabilities(model, ollamaUrl, fetchImpl)
  if (live) return live.includes("thinking")
  const e = loadCatalog().find((x) => x.tag && sameModel(x.tag, model))
  if (e?.capsVerified) return e.capabilities.includes("thinking")
  return null
}

// ---- installed list: EchoNexus /api/models when present, else Ollama /api/tags ----
export interface InstalledProbe { source: "echonexus:/api/models" | "ollama:/api/tags"; up: boolean; models: string[]; caps: Record<string, string[]>; error: string | null }

export function parseModelsApi(d: unknown): { models: string[]; caps: Record<string, string[]> } | null {
  const list = Array.isArray(d) ? d : d && typeof d === "object" ? ((d as Record<string, unknown>).models ?? (d as Record<string, unknown>).installed ?? (d as Record<string, unknown>).data) : null
  if (!Array.isArray(list)) return null
  const models: string[] = []
  const caps: Record<string, string[]> = {}
  for (const m of list) {
    if (typeof m === "string") { models.push(m); continue }
    if (!m || typeof m !== "object") continue
    const o = m as Record<string, unknown>
    const name = String(o.name ?? o.tag ?? o.model ?? o.id ?? "")
    if (!name) continue
    if (o.installed === false || o.present === false || o.status === "missing") continue
    models.push(name)
    const c = Array.isArray(o.capabilities) ? o.capabilities.map(String) : []
    if (o.thinking === true && !c.includes("thinking")) c.push("thinking")
    if (c.length) caps[name] = c
  }
  return { models, caps }
}

export async function probeInstalled(opts: { selfUrl?: string; token?: string; fetchImpl?: typeof fetch } = {}): Promise<InstalledProbe> {
  const f = opts.fetchImpl ?? fetch
  const self = opts.selfUrl ?? `http://127.0.0.1:${process.env.PORT || 3100}`
  try {
    const r = await f(`${self}/api/models`, { headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {}, signal: AbortSignal.timeout(2500), cache: "no-store" })
    if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) {
      const p = parseModelsApi(await r.json())
      if (p) return { source: "echonexus:/api/models", up: true, models: p.models, caps: p.caps, error: null }
    }
  } catch {
    /* route absent or unreachable: fall back */
  }
  const h = await ollamaHealth()
  return { source: "ollama:/api/tags", up: h.up, models: h.models.map((m) => m.name), caps: {}, error: h.error }
}

export async function catalogView(ollamaUrl: string, probe: InstalledProbe): Promise<CatalogRow[]> {
  const rows: CatalogRow[] = []
  const seen = new Set<string>()
  for (const e of loadCatalog()) {
    const installedName = e.tag ? probe.models.find((m) => sameModel(m, e.tag!)) : undefined
    if (e.tag) seen.add(e.tag)
    let thinking: boolean | null = null
    const liveCaps = installedName ? probe.caps[installedName] ?? (await showCapabilities(installedName, ollamaUrl)) : null
    const caps = liveCaps ?? e.capabilities
    if (liveCaps) thinking = liveCaps.includes("thinking")
    else if (e.capsVerified) thinking = e.capabilities.includes("thinking")
    rows.push({ ...e, capabilities: caps, capsVerified: Boolean(liveCaps) || e.capsVerified, sources: e.source.split("+"), installed: Boolean(installedName), pull: e.tag && e.runtime === "ollama" && !installedName ? `ollama pull ${e.tag}` : null, thinking })
  }
  for (const m of probe.models) {
    if (/embed/i.test(m) || [...seen].some((t) => sameModel(t, m))) continue
    const caps = probe.caps[m] ?? (await showCapabilities(m, ollamaUrl))
    rows.push({ tag: m, label: `${m} (installed, not in catalog)`, roles: [], capabilities: caps ?? [], capsVerified: Boolean(caps), sizeGB: null, contextMax: null, abliterated: /abliterated|uncensored/i.test(m), fitsVram: null, runtime: "ollama", source: "installed", control: null, note: null, sources: ["installed"], installed: true, pull: null, thinking: caps ? caps.includes("thinking") : null })
  }
  // abliterated/uncensored first, then installed, then by label
  return rows.sort((a, b) => Number(b.installed) - Number(a.installed) || Number(b.abliterated) - Number(a.abliterated) || a.label.localeCompare(b.label))
}

// ---- Hermes Agent (Nous Research) as an OpenAI-compatible backend ----
export interface HermesProbe { reachable: boolean; url: string; models: string[]; tools: "PARTIAL"; error: string | null; note: string }
export function hermesUrl(env: Record<string, string | undefined> = process.env, ollamaUrl = "http://host.docker.internal:11434"): string {
  if (env.COMPANION_HERMES_URL?.trim()) return env.COMPANION_HERMES_URL.trim().replace(/\/$/, "")
  try {
    const u = new URL(ollamaUrl)
    return `${u.protocol}//${u.hostname}:8642/v1`
  } catch {
    return "http://host.docker.internal:8642/v1"
  }
}
export async function probeHermes(url: string, fetchImpl: typeof fetch = fetch, key = process.env.COMPANION_HERMES_KEY): Promise<HermesProbe> {
  const note = "Hermes Agent runs its own agent loop on top of Ollama (127.0.0.1:11434/v1 on the host). Tool use is PARTIAL: it has been answering without actually running tools."
  try {
    const r = await fetchImpl(`${url}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(2000) })
    if (!r.ok) return { reachable: false, url, models: [], tools: "PARTIAL", error: `HTTP ${r.status}`, note }
    const d = (await r.json()) as { data?: Array<{ id?: string }> }
    return { reachable: true, url, models: (d.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean), tools: "PARTIAL", error: null, note }
  } catch (e) {
    return { reachable: false, url, models: [], tools: "PARTIAL", error: String((e as Error).message ?? e).slice(0, 120), note }
  }
}
export async function hermesChat(url: string, model: string, messages: Array<{ role: string; content: string }>, signal?: AbortSignal, fetchImpl: typeof fetch = fetch, key = process.env.COMPANION_HERMES_KEY): Promise<{ ok: boolean; text: string; error?: string }> {
  try {
    const r = await fetchImpl(`${url}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model, messages, stream: false }), signal: signal ?? AbortSignal.timeout(300_000) })
    if (!r.ok) return { ok: false, text: "", error: `Hermes HTTP ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}` }
    const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> }
    return { ok: true, text: d.choices?.[0]?.message?.content ?? "" }
  } catch (e) {
    return { ok: false, text: "", error: `Hermes unreachable (${String((e as Error).message ?? e).slice(0, 120)})` }
  }
}
