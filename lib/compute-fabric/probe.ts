/**
 * Live capability probes. Never invents CPU, RAM, GPU, or runtime availability.
 *
 * llama.cpp and vLLM are only probed when an env URL is set — there is no
 * implicit default port (8080/8000 are commonly used by unrelated services).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { execFile } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import os from "node:os"
import type { CpuProbe, GpuProbe, RamProbe, RuntimeEndpoint, RuntimeKind } from "./types"

export interface HttpProbeResult {
  ok: boolean
  status: number | null
  body: unknown
  latencyMs: number
  error?: string
}

export interface PostJsonResult {
  ok: boolean
  status: number | null
  body: unknown
  error?: string
}

export interface ProbeHooks {
  readCpuInfo?: () => string
  readMemInfo?: () => string
  readOsRelease?: () => string
  hostname?: () => string
  arch?: () => string
  logicalCpus?: () => number
  nvidiaSmi?: () => Promise<string | null>
  fetchJson?: (url: string, timeoutMs: number) => Promise<HttpProbeResult>
  postJson?: (url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) => Promise<PostJsonResult>
  now?: () => number
  env?: Record<string, string | undefined>
}

export const DEFAULT_OLLAMA = "http://127.0.0.1:11434"
export const DEFAULT_LM_STUDIO = "http://127.0.0.1:1234"
export const HEALTH_TIMEOUT_MS = 2000

function envOf(hooks?: ProbeHooks): Record<string, string | undefined> {
  return hooks?.env ?? process.env
}

export function stripSlash(url: string): string {
  return url.replace(/\/+$/, "")
}

export function probeCpu(hooks?: ProbeHooks): CpuProbe {
  let raw = ""
  try {
    raw = hooks?.readCpuInfo ? hooks.readCpuInfo() : readFileSync("/proc/cpuinfo", "utf8")
  } catch {
    return {
      source: "unavailable",
      modelName: null,
      architecture: hooks?.arch ? hooks.arch() : os.arch(),
      logicalCpus: hooks?.logicalCpus ? hooks.logicalCpus() : os.cpus().length,
      hypervisor: null,
    }
  }
  const modelName =
    firstMatch(raw, /^model name\s*:\s*(.+)$/m) ||
    firstMatch(raw, /^Hardware\s*:\s*(.+)$/m) ||
    firstMatch(raw, /^Processor\s*:\s*(.+)$/m)
  const hypervisor = /^flags\s*:.*\bhypervisor\b/m.test(raw) ? "hypervisor-flag" : null
  let logicalCpus: number | null = null
  if (hooks?.logicalCpus) logicalCpus = hooks.logicalCpus()
  else {
    const procs = raw.match(/^processor\s*:/gm)
    logicalCpus = procs ? procs.length : os.cpus().length
  }
  return {
    source: "procfs",
    modelName: modelName?.trim() || null,
    architecture: hooks?.arch ? hooks.arch() : os.arch(),
    logicalCpus,
    hypervisor,
  }
}

export function probeRam(hooks?: ProbeHooks): RamProbe {
  let raw = ""
  try {
    raw = hooks?.readMemInfo ? hooks.readMemInfo() : readFileSync("/proc/meminfo", "utf8")
  } catch {
    return { source: "unavailable", memTotalBytes: null, memAvailableBytes: null }
  }
  const totalKb = parseKb(raw, "MemTotal")
  const availKb = parseKb(raw, "MemAvailable")
  return {
    source: "procfs",
    memTotalBytes: totalKb != null ? totalKb * 1024 : null,
    memAvailableBytes: availKb != null ? availKb * 1024 : null,
  }
}

export async function probeGpu(hooks?: ProbeHooks): Promise<GpuProbe> {
  let csv: string | null
  try {
    csv = hooks?.nvidiaSmi ? await hooks.nvidiaSmi() : await runNvidiaSmi()
  } catch (err) {
    return {
      source: "unavailable",
      present: false,
      devices: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }
  if (csv == null) {
    return {
      source: "unavailable",
      present: false,
      devices: [],
      error: "nvidia-smi not present",
    }
  }
  const devices = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(",").map((p) => p.trim())
      const memory = parts[1] ? Number(parts[1]) : NaN
      return {
        name: parts[0] || "unknown",
        memoryTotalMiB: Number.isFinite(memory) ? memory : null,
        driverVersion: parts[2] || null,
      }
    })
  return { source: "nvidia-smi", present: devices.length > 0, devices, error: null }
}

export function probeOsPrettyName(hooks?: ProbeHooks): string | null {
  try {
    const raw = hooks?.readOsRelease
      ? hooks.readOsRelease()
      : existsSync("/etc/os-release")
        ? readFileSync("/etc/os-release", "utf8")
        : ""
    const pretty = firstMatch(raw, /^PRETTY_NAME=(.*)$/m)
    if (!pretty) return null
    return pretty.replace(/^"|"$/g, "").trim() || null
  } catch {
    return null
  }
}

export function probeHostname(hooks?: ProbeHooks): string | null {
  try {
    return (hooks?.hostname ? hooks.hostname() : os.hostname()) || null
  } catch {
    return null
  }
}

/** Resolve runtime URLs from env. llama.cpp / vLLM have no implicit default port. */
export function runtimeTargets(hooks?: ProbeHooks): Array<{
  runtime: RuntimeKind
  baseUrl: string
  urlSource: string
}> {
  const env = envOf(hooks)
  const out: Array<{ runtime: RuntimeKind; baseUrl: string; urlSource: string }> = []

  const ollama = env.OLLAMA_BASE_URL?.trim() || env.LOCAL_LLM_BASE_URL?.trim() || ""
  if (ollama) out.push({ runtime: "ollama", baseUrl: stripSlash(ollama), urlSource: env.OLLAMA_BASE_URL?.trim() ? "OLLAMA_BASE_URL" : "LOCAL_LLM_BASE_URL" })
  else out.push({ runtime: "ollama", baseUrl: DEFAULT_OLLAMA, urlSource: "default well-known port 11434" })

  const lm = env.LM_STUDIO_BASE_URL?.trim() || ""
  if (lm) out.push({ runtime: "lmstudio", baseUrl: stripSlash(lm), urlSource: "LM_STUDIO_BASE_URL" })
  else out.push({ runtime: "lmstudio", baseUrl: DEFAULT_LM_STUDIO, urlSource: "default well-known port 1234" })

  const llama = env.LLAMACPP_BASE_URL?.trim() || ""
  if (llama) out.push({ runtime: "llamacpp", baseUrl: stripSlash(llama), urlSource: "LLAMACPP_BASE_URL" })

  const vllm = env.VLLM_BASE_URL?.trim() || ""
  if (vllm) out.push({ runtime: "vllm", baseUrl: stripSlash(vllm), urlSource: "VLLM_BASE_URL" })

  return out
}

export function healthUrl(runtime: RuntimeKind, baseUrl: string): string {
  if (runtime === "ollama") return `${stripSlash(baseUrl)}/api/tags`
  return `${stripSlash(baseUrl)}/v1/models`
}

export function extractModelNames(runtime: RuntimeKind, body: unknown): string[] {
  if (!body || typeof body !== "object") return []
  if (runtime === "ollama") {
    const models = (body as { models?: unknown }).models
    if (!Array.isArray(models)) return []
    return models
      .map((m) => {
        if (!m || typeof m !== "object") return ""
        const rec = m as { name?: unknown; model?: unknown }
        return typeof rec.name === "string" ? rec.name : typeof rec.model === "string" ? rec.model : ""
      })
      .filter(Boolean)
  }
  const data = (body as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  return data
    .map((m) => {
      if (!m || typeof m !== "object") return ""
      const rec = m as { id?: unknown }
      return typeof rec.id === "string" ? rec.id : ""
    })
    .filter(Boolean)
}

export async function probeRuntime(
  runtime: RuntimeKind,
  baseUrl: string,
  urlSource: string,
  hooks?: ProbeHooks,
): Promise<RuntimeEndpoint> {
  const now = hooks?.now ? hooks.now() : Date.now()
  const url = healthUrl(runtime, baseUrl)
  const fetcher = hooks?.fetchJson ?? defaultFetchJson
  const result = await fetcher(url, HEALTH_TIMEOUT_MS)
  if (!result.ok) {
    return {
      runtime,
      baseUrl: stripSlash(baseUrl),
      reachable: false,
      latencyMs: result.latencyMs,
      models: [],
      error: result.error || (result.status != null ? `http ${result.status}` : "unreachable"),
      probedAt: now,
      urlSource,
    }
  }
  return {
    runtime,
    baseUrl: stripSlash(baseUrl),
    reachable: true,
    latencyMs: result.latencyMs,
    models: extractModelNames(runtime, result.body),
    error: null,
    probedAt: now,
    urlSource,
  }
}

export async function probeRuntimes(hooks?: ProbeHooks): Promise<RuntimeEndpoint[]> {
  const targets = runtimeTargets(hooks)
  return Promise.all(targets.map((t) => probeRuntime(t.runtime, t.baseUrl, t.urlSource, hooks)))
}

export async function defaultFetchJson(url: string, timeoutMs: number): Promise<HttpProbeResult> {
  const started = Date.now()
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: "GET", signal: ctrl.signal, headers: { accept: "application/json" } })
    const latencyMs = Date.now() - started
    const text = await res.text()
    let body: unknown = text
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = text.slice(0, 240)
    }
    if (!res.ok) {
      return { ok: false, status: res.status, body, latencyMs, error: `http ${res.status}` }
    }
    return { ok: true, status: res.status, body, latencyMs }
  } catch (err) {
    const latencyMs = Date.now() - started
    const msg = err instanceof Error ? err.message : String(err)
    const error = /abort/i.test(msg) ? `timeout after ${timeoutMs}ms` : msg
    return { ok: false, status: null, body: null, latencyMs, error }
  } finally {
    clearTimeout(t)
  }
}

function runNvidiaSmi(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      "nvidia-smi",
      ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
      { timeout: 2000, maxBuffer: 64 * 1024 },
      (err, stdout) => {
        if (err) {
          const msg = err.message || String(err)
          if (/ENOENT|not found/i.test(msg)) {
            resolve(null)
            return
          }
          reject(err)
          return
        }
        resolve(String(stdout || ""))
      },
    )
  })
}

function firstMatch(raw: string, re: RegExp): string | null {
  const m = raw.match(re)
  return m?.[1] ?? null
}

function parseKb(raw: string, key: string): number | null {
  const m = raw.match(new RegExp(`^${key}:\\s*(\\d+)\\s*kB`, "m"))
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) ? n : null
}
