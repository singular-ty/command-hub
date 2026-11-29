/**
 * Server-side client for a locally running iKy backend (GPL-3.0, kennbroorg/iKy).
 * Talks to iKy's own HTTP API only; never vendors iKy code, never returns canned data.
 *
 * Honesty rules enforced here:
 *  - every dispatch sends dev_mode:false so iKy never answers from its local golden files;
 *  - if iKy is not reachable, callers get { running:false } with start steps, never results;
 *  - Python tracebacks (local paths) are stripped before data leaves the server;
 *  - API key VALUES are never returned — only which iKy key fields are filled.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { IKY_MODULE_IDS, IKY_START_STEPS } from "./catalog"

export interface IkyHooks {
  env?: Record<string, string | undefined>
  fetchJson?: (url: string, init: { method: string; body?: string; timeoutMs: number }) => Promise<{ ok: boolean; status: number; body: unknown }>
}

const DEFAULT_URL = "http://127.0.0.1:5000"
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME = /^[A-Za-z0-9._-]{1,64}$/
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/

/**
 * Container-network names that resolve only inside the operator's own Docker setup:
 * `iky-backend` is the docker-compose.iky.yml service, `host.docker.internal` is Docker Desktop's
 * host alias. Extra single-label names can be added with IKY_API_HOST_ALLOW (comma-separated).
 */
export const IKY_CONTAINER_HOSTS = ["iky-backend", "host.docker.internal"] as const
const SINGLE_LABEL = /^[a-z0-9](?:[a-z0-9_-]{0,62})$/

export function isAllowedContainerHost(host: string, env: Record<string, string | undefined> = process.env): boolean {
  const h = host.toLowerCase()
  if ((IKY_CONTAINER_HOSTS as readonly string[]).includes(h)) return true
  const extra = (env.IKY_API_HOST_ALLOW || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter((x) => SINGLE_LABEL.test(x))
  return extra.includes(h)
}

function isPrivateHost(host: string, env: Record<string, string | undefined> = process.env): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase()
  if (h === "localhost" || h === "::1") return true
  if (isAllowedContainerHost(h, env)) return true
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function ikyBaseUrl(env: Record<string, string | undefined> = process.env): { ok: true; url: string } | { ok: false; error: string } {
  const raw = (env.IKY_API_URL || DEFAULT_URL).trim()
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { ok: false, error: "IKY_API_URL is not a valid URL" }
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: "IKY_API_URL must be http(s)" }
  if (!isPrivateHost(u.hostname, env)) return { ok: false, error: "IKY_API_URL must point at loopback, a private-LAN host, or the operator's own container network (iky-backend / host.docker.internal); iKy is run by the operator, not a third party" }
  return { ok: true, url: u.origin }
}

async function defaultFetchJson(url: string, init: { method: string; body?: string; timeoutMs: number }) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), init.timeoutMs)
  try {
    const res = await fetch(url, {
      method: init.method,
      headers: init.body ? { "content-type": "application/json" } : undefined,
      body: init.body,
      signal: ctl.signal,
      cache: "no-store",
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = { nonJson: text.slice(0, 200) }
    }
    return { ok: res.ok, status: res.status, body }
  } finally {
    clearTimeout(t)
  }
}

export type IkyStatus =
  | { running: true; url: string; modules: string[]; keyFieldsSet: string[] | null }
  | { running: false; url: string | null; reason: string; startSteps: string[] }

export async function ikyStatus(hooks: IkyHooks = {}): Promise<IkyStatus> {
  const base = ikyBaseUrl(hooks.env)
  if (!base.ok) return { running: false, url: null, reason: base.error, startSteps: IKY_START_STEPS }
  const fj = hooks.fetchJson ?? defaultFetchJson
  try {
    const r = await fj(`${base.url}/tasklist`, { method: "GET", timeoutMs: 3000 })
    const mods = (r.body as { modules?: unknown })?.modules
    if (!r.ok || !Array.isArray(mods)) {
      return { running: false, url: base.url, reason: `iKy at ${base.url} answered HTTP ${r.status} without a module list`, startSteps: IKY_START_STEPS }
    }
    let keyFieldsSet: string[] | null = null
    try {
      const k = await fj(`${base.url}/apikey`, { method: "POST", body: "{}", timeoutMs: 3000 })
      const keys = (k.body as { keys?: unknown })?.keys
      if (k.ok && Array.isArray(keys)) {
        keyFieldsSet = keys
          .filter((x): x is { name: string; key?: unknown } => !!x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string")
          .filter((x) => typeof x.key === "string" && x.key.trim() !== "")
          .map((x) => x.name)
      }
    } catch {
      keyFieldsSet = null
    }
    return { running: true, url: base.url, modules: mods.filter((m): m is string => typeof m === "string"), keyFieldsSet }
  } catch (e) {
    return { running: false, url: base.url, reason: `iKy not reachable at ${base.url} (${(e as Error).name === "AbortError" ? "timeout" : (e as Error).message})`, startSteps: IKY_START_STEPS }
  }
}

export function validateSelector(selector: string): { ok: true; kind: "username" | "email" } | { ok: false; error: string } {
  const s = selector.trim()
  if (EMAIL.test(s)) return { ok: true, kind: "email" }
  if (USERNAME.test(s)) return { ok: true, kind: "username" }
  return { ok: false, error: "selector must be a username ([A-Za-z0-9._-], ≤64) or an email address" }
}

export type IkyDispatch =
  | { ok: true; module: string; task: string; selector: string }
  | { ok: false; status: number; error: string; running?: false; startSteps?: string[] }

export async function ikyDispatch(module: string, selector: string, hooks: IkyHooks = {}): Promise<IkyDispatch> {
  if (!IKY_MODULE_IDS.has(module)) return { ok: false, status: 400, error: `unknown iKy module '${module}'` }
  const v = validateSelector(selector)
  if (!v.ok) return { ok: false, status: 400, error: v.error }
  const base = ikyBaseUrl(hooks.env)
  if (!base.ok) return { ok: false, status: 400, error: base.error }
  const fj = hooks.fetchJson ?? defaultFetchJson
  try {
    const r = await fj(`${base.url}/${module}`, {
      method: "POST",
      // dev_mode:false — never let iKy answer from golden output files.
      body: JSON.stringify({ username: selector.trim(), from: "command-hub", dev_mode: false }),
      timeoutMs: 15000,
    })
    const task = (r.body as { task?: unknown })?.task
    if (!r.ok || typeof task !== "string" || !TASK_ID.test(task)) {
      return { ok: false, status: 502, error: `iKy rejected the dispatch (HTTP ${r.status})` }
    }
    return { ok: true, module, task, selector: selector.trim() }
  } catch (e) {
    return { ok: false, status: 503, error: `iKy not reachable at ${base.url}: ${(e as Error).message}`, running: false, startSteps: IKY_START_STEPS }
  }
}

export function isTaskId(id: string): boolean {
  return TASK_ID.test(id)
}

export async function ikyTaskState(task: string, module: string, hooks: IkyHooks = {}): Promise<{ ok: boolean; status: number; state?: string; error?: string }> {
  if (!isTaskId(task)) return { ok: false, status: 400, error: "invalid task id" }
  if (!IKY_MODULE_IDS.has(module)) return { ok: false, status: 400, error: "unknown module" }
  const base = ikyBaseUrl(hooks.env)
  if (!base.ok) return { ok: false, status: 400, error: base.error }
  const fj = hooks.fetchJson ?? defaultFetchJson
  try {
    const r = await fj(`${base.url}/state/${task}/${module}`, { method: "GET", timeoutMs: 5000 })
    const state = (r.body as { state?: unknown })?.state
    if (!r.ok || typeof state !== "string") return { ok: false, status: 502, error: `iKy state HTTP ${r.status}` }
    return { ok: true, status: 200, state }
  } catch (e) {
    return { ok: false, status: 503, error: `iKy not reachable: ${(e as Error).message}` }
  }
}

/** Recursively drop `traceback` fields (they carry server file paths). */
export function stripTracebacks(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripTracebacks)
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k === "traceback") continue
      out[k] = stripTracebacks(val)
    }
    return out
  }
  return v
}

export async function ikyTaskResult(task: string, hooks: IkyHooks = {}): Promise<{ ok: boolean; status: number; result?: unknown; error?: string }> {
  if (!isTaskId(task)) return { ok: false, status: 400, error: "invalid task id" }
  const base = ikyBaseUrl(hooks.env)
  if (!base.ok) return { ok: false, status: 400, error: base.error }
  const fj = hooks.fetchJson ?? defaultFetchJson
  try {
    const r = await fj(`${base.url}/result/${task}`, { method: "GET", timeoutMs: 130000 })
    if (!r.ok) return { ok: false, status: r.status === 504 ? 504 : 502, error: `iKy result HTTP ${r.status} (task failed or timed out inside iKy)` }
    return { ok: true, status: 200, result: stripTracebacks((r.body as { result?: unknown })?.result ?? null) }
  } catch (e) {
    return { ok: false, status: 503, error: `iKy not reachable: ${(e as Error).message}` }
  }
}
