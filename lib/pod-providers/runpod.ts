/**
 * RunPod pod adapter — REST API v2 (https://api.runpod.io/v2, OpenAPI read 2026-11-29).
 *   GET  /v2/catalog/gpus      GPU types + per-cloud list price
 *   GET  /v2/billing/balance   account balance (USD)
 *   POST /v2/pods              create (cloud COMMUNITY by default, ports ["22/tcp"] only, startSsh)
 *   GET  /v2/pods/{id}         status + ssh.direct endpoint
 *   DELETE /v2/pods/{id}       terminate (204)
 * Key: RUNPOD_API_KEY (Bearer). One operator account only — no multi-account chaining.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { envOf, jsonRequest, keyFrom, notConfigured } from "./http"
import { assertTunnelOnly, ollamaBootstrap } from "./tunnel"
import { tunnelCommandFor, type CreatePodRequest, type GpuOffer, type PodHandle, type PodProvider, type ProviderHooks, type ProviderResult, type ProviderStatus } from "./types"

export const RUNPOD_KEY_ENV = "RUNPOD_API_KEY"
const BASE = "https://api.runpod.io/v2"
export const RUNPOD_DEFAULT_IMAGE = "runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04"

interface RpGpu {
  id: string
  name: string
  memory: number
  secure: boolean
  community: boolean
  price: { secure: number; community: number }
}
interface RpPod {
  id: string
  name?: string
  status?: string
  cost?: number
  ssh?: { direct?: { host: string; port: number; username: string } | null; proxy?: unknown } | null
}

function auth(key: string) {
  return { Authorization: `Bearer ${key}` }
}

function toHandle(p: RpPod): PodHandle {
  const d = p.ssh?.direct ?? null
  const ssh = d ? { host: d.host, port: d.port, user: d.username } : null
  return { provider: "runpod", podId: p.id, status: p.status ?? "UNKNOWN", usdPerHour: typeof p.cost === "number" ? p.cost : 0, ssh, tunnelCommand: tunnelCommandFor(ssh) }
}

export function runpodCreateBody(req: CreatePodRequest, env: Record<string, string | undefined> = process.env) {
  const cloud = (env.RUNPOD_CLOUD || "COMMUNITY").toUpperCase() === "SECURE" ? "SECURE" : "COMMUNITY"
  const body = {
    name: (req.label || "hub-pod").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60),
    cloud,
    gpu: { id: req.offerId, count: Math.max(1, Math.min(8, req.gpuCount ?? 1)) },
    image: req.image || env.POD_IMAGE || RUNPOD_DEFAULT_IMAGE,
    disk: Math.max(20, Math.min(500, req.diskGb ?? 60)),
    ports: ["22/tcp"],
    startSsh: true,
    env: { OLLAMA_HOST: "127.0.0.1:11434" },
    args: ollamaBootstrap("/start.sh"),
  }
  assertTunnelOnly(body.ports)
  return body
}

export const runpodProvider: PodProvider = {
  id: "runpod",
  label: "Runpod (Community Cloud)",
  keyEnv: RUNPOD_KEY_ENV,

  async status(hooks?: ProviderHooks): Promise<ProviderStatus> {
    const key = keyFrom(hooks, RUNPOD_KEY_ENV)
    const base: ProviderStatus = { id: "runpod", label: this.label, keyEnv: RUNPOD_KEY_ENV, keyPresent: !!key, state: "not_configured", note: "set RUNPOD_API_KEY (Runpod console → Settings → API Keys). Fund the account; card or crypto via Crypto.com (KYC before first crypto payment)." }
    if (!key) return base
    const r = await jsonRequest<{ balanceAmount: number }>(`${BASE}/billing/balance`, { headers: auth(key) }, hooks)
    if (!r.ok) return { ...base, state: "error", note: "key present but balance call failed", error: r.error }
    return { ...base, state: "ready", note: "ready — pods are created on Community Cloud, SSH-only, behind the spend cap", balanceUsd: r.data?.balanceAmount ?? null }
  },

  async offers(opts, hooks): Promise<ProviderResult<GpuOffer[]>> {
    const key = keyFrom(hooks, RUNPOD_KEY_ENV)
    if (!key) return notConfigured(RUNPOD_KEY_ENV)
    const r = await jsonRequest<{ gpus: RpGpu[] }>(`${BASE}/catalog/gpus`, { headers: auth(key) }, hooks)
    if (!r.ok) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    const secure = (envOf(hooks).RUNPOD_CLOUD || "").toUpperCase() === "SECURE"
    const want = (opts.gpu || "").toLowerCase()
    const list = (r.data?.gpus ?? [])
      .filter((g) => (secure ? g.secure : g.community))
      .filter((g) => !want || g.id.toLowerCase().includes(want) || g.name.toLowerCase().includes(want))
      .map<GpuOffer>((g) => ({ provider: "runpod", offerId: g.id, gpu: g.name, vramGb: g.memory, count: 1, usdPerHour: secure ? g.price.secure : g.price.community, kind: secure ? "secure" : "community" }))
      .filter((o) => o.usdPerHour > 0)
      .sort((a, b) => a.usdPerHour - b.usdPerHour)
      .slice(0, opts.limit ?? 25)
    return { ok: true, status: "complete", data: list }
  },

  async create(req, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, RUNPOD_KEY_ENV)
    if (!key) return notConfigured(RUNPOD_KEY_ENV)
    const r = await jsonRequest<RpPod>(`${BASE}/pods`, { method: "POST", headers: auth(key), body: runpodCreateBody(req, envOf(hooks)) }, hooks)
    if (!r.ok || !r.data?.id) return { ok: false, status: "error", error: r.error ?? "no pod id in response", httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: toHandle(r.data) }
  },

  async get(podId, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, RUNPOD_KEY_ENV)
    if (!key) return notConfigured(RUNPOD_KEY_ENV)
    const r = await jsonRequest<RpPod>(`${BASE}/pods/${encodeURIComponent(podId)}`, { headers: auth(key) }, hooks)
    if (!r.ok || !r.data) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: toHandle(r.data) }
  },

  async destroy(podId, hooks): Promise<ProviderResult<{ destroyed: true }>> {
    const key = keyFrom(hooks, RUNPOD_KEY_ENV)
    if (!key) return notConfigured(RUNPOD_KEY_ENV)
    const r = await jsonRequest<unknown>(`${BASE}/pods/${encodeURIComponent(podId)}`, { method: "DELETE", headers: auth(key) }, hooks)
    if (!r.ok && r.httpStatus !== 404) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: { destroyed: true } }
  },
}
