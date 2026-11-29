/**
 * Vast.ai adapter — console API v0 (docs.vast.ai/api-reference, read 2026-11-29).
 *   POST   /api/v0/bundles/            search offers (public market read; works without a key)
 *   PUT    /api/v0/asks/{offer_id}/    create instance (on-demand), runtype ssh, no extra ports
 *   GET    /api/v0/instances/{id}/     status + ssh_host/ssh_port
 *   DELETE /api/v0/instances/{id}/     destroy (stops ALL billing incl. storage)
 *   GET    /api/v0/users/current/      balance (credit)
 * Key: VAST_API_KEY (Bearer). SSH uses the public key registered on the Vast account.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { jsonRequest, keyFrom, notConfigured } from "./http"
import { ollamaBootstrap } from "./tunnel"
import { tunnelCommandFor, type GpuOffer, type PodHandle, type PodProvider, type ProviderHooks, type ProviderResult, type ProviderStatus } from "./types"

export const VAST_KEY_ENV = "VAST_API_KEY"
const BASE = "https://console.vast.ai/api/v0"
export const VAST_DEFAULT_IMAGE = "vastai/base-image:@vastai-automatic-tag"

interface VastOffer {
  id: number
  gpu_name: string
  num_gpus: number
  gpu_ram?: number
  dph_total: number
  reliability2?: number
  reliability?: number
  geolocation?: string
  verified?: boolean
}
interface VastInstance {
  id: number
  actual_status?: string | null
  cur_state?: string
  dph_total?: number
  ssh_host?: string
  ssh_port?: number
}

function auth(key: string | null): Record<string, string> {
  return key ? { Authorization: `Bearer ${key}` } : {}
}

export function vastSearchBody(gpu: string | undefined, limit: number) {
  const body: Record<string, unknown> = {
    rentable: { eq: true },
    verified: { eq: true },
    reliability: { gte: 0.98 },
    num_gpus: { gte: 1 },
    type: "ondemand",
    order: [["dph_total", "asc"]],
    limit,
  }
  if (gpu) body.gpu_name = { in: [gpu.replace(/_/g, " ")] }
  return body
}

export function vastCreateBody(req: { image?: string; diskGb?: number; label?: string }, env: Record<string, string | undefined> = process.env) {
  return {
    image: req.image || env.POD_IMAGE_VAST || VAST_DEFAULT_IMAGE,
    disk: Math.max(20, Math.min(500, req.diskGb ?? 60)),
    label: (req.label || "hub-pod").slice(0, 60),
    runtype: "ssh",
    // no "-p host:container" entries: SSH (Vast's own) is the only way in
    env: { OLLAMA_HOST: "127.0.0.1:11434" },
    onstart: ollamaBootstrap(null).replace(" && exec sleep infinity", ""),
    cancel_unavail: true,
  }
}

function toHandle(i: VastInstance): PodHandle {
  const ssh = i.ssh_host && i.ssh_port ? { host: i.ssh_host, port: i.ssh_port, user: "root" } : null
  return { provider: "vast", podId: String(i.id), status: i.actual_status || i.cur_state || "UNKNOWN", usdPerHour: i.dph_total ?? 0, ssh, tunnelCommand: tunnelCommandFor(ssh) }
}

export const vastProvider: PodProvider = {
  id: "vast",
  label: "Vast.ai (marketplace, verified hosts)",
  keyEnv: VAST_KEY_ENV,

  async status(hooks?: ProviderHooks): Promise<ProviderStatus> {
    const key = keyFrom(hooks, VAST_KEY_ENV)
    const base: ProviderStatus = { id: "vast", label: this.label, keyEnv: VAST_KEY_ENV, keyPresent: !!key, state: "not_configured", note: "set VAST_API_KEY (console.vast.ai → Account → Keys). Offers are readable without a key. Crypto top-ups via BitPay / Crypto.com (non-refundable)." }
    if (!key) return base
    const r = await jsonRequest<{ credit?: number; balance?: number }>(`${BASE}/users/current/`, { headers: auth(key) }, hooks)
    if (!r.ok) return { ...base, state: "error", note: "key present but account call failed", error: r.error }
    return { ...base, state: "ready", note: "ready — verified hosts, on-demand, SSH-only, behind the spend cap", balanceUsd: typeof r.data?.credit === "number" ? r.data.credit : null }
  },

  async offers(opts, hooks): Promise<ProviderResult<GpuOffer[]>> {
    const key = keyFrom(hooks, VAST_KEY_ENV)
    const r = await jsonRequest<{ offers: VastOffer[] }>(`${BASE}/bundles/`, { method: "POST", headers: auth(key), body: vastSearchBody(opts.gpu, opts.limit ?? 15) }, hooks)
    if (!r.ok) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    const list = (r.data?.offers ?? [])
      .filter((o) => typeof o.dph_total === "number" && o.dph_total > 0)
      .map<GpuOffer>((o) => ({
        provider: "vast",
        offerId: String(o.id),
        gpu: o.gpu_name,
        vramGb: typeof o.gpu_ram === "number" ? Math.round(o.gpu_ram / 1024) : null,
        count: o.num_gpus,
        usdPerHour: Math.round(o.dph_total * 10000) / 10000,
        kind: "ondemand",
        reliability: o.reliability2 ?? o.reliability ?? null,
        location: o.geolocation ?? null,
      }))
      .sort((a, b) => a.usdPerHour - b.usdPerHour)
    return { ok: true, status: "complete", data: list }
  },

  async create(req, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, VAST_KEY_ENV)
    if (!key) return notConfigured(VAST_KEY_ENV)
    if (!/^\d+$/.test(req.offerId)) return { ok: false, status: "error", error: "Vast offerId must be a numeric ask id from a live search" }
    const r = await jsonRequest<{ success?: boolean; new_contract?: number }>(`${BASE}/asks/${req.offerId}/`, { method: "PUT", headers: auth(key), body: vastCreateBody(req, hooks?.env ?? process.env) }, hooks)
    if (!r.ok || !r.data?.new_contract) return { ok: false, status: "error", error: r.error ?? "no new_contract in response", httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: { provider: "vast", podId: String(r.data.new_contract), status: "creating", usdPerHour: req.usdPerHour, ssh: null, tunnelCommand: null } }
  },

  async get(podId, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, VAST_KEY_ENV)
    if (!key) return notConfigured(VAST_KEY_ENV)
    const r = await jsonRequest<{ instances?: VastInstance }>(`${BASE}/instances/${encodeURIComponent(podId)}/`, { headers: auth(key) }, hooks)
    if (!r.ok || !r.data?.instances) return { ok: false, status: "error", error: r.error ?? "instance not found", httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: toHandle(r.data.instances) }
  },

  async destroy(podId, hooks): Promise<ProviderResult<{ destroyed: true }>> {
    const key = keyFrom(hooks, VAST_KEY_ENV)
    if (!key) return notConfigured(VAST_KEY_ENV)
    const r = await jsonRequest<unknown>(`${BASE}/instances/${encodeURIComponent(podId)}/`, { method: "DELETE", headers: auth(key) }, hooks)
    if (!r.ok && r.httpStatus !== 404) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: { destroyed: true } }
  },
}
