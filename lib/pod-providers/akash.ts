/**
 * Akash adapter — Console managed-wallet API (akash.network/docs/api-documentation/console-api, read 2026-11-29).
 *   GET    https://console-api.akash.network/v1/gpu-prices   public per-model price feed (no key)
 *   POST   /v1/deployments  { data: { sdl, runtimeLimitHours } }  → dseq (Console funds escrow from credits)
 *   GET    /v1/bids?dseq=   provider bids (30–60 s)
 *   POST   /v1/leases       { leases: [{ dseq, gseq, oseq, provider }] }
 *   GET    /v1/deployments/{dseq}
 *   DELETE /v1/deployments/{dseq}   close; unused escrow returns to the balance
 * Key: AKASH_API_KEY (x-api-key, Console → Settings → API Keys). Credits are bought by card in
 * Console; self-custody AKT/ACT goes through Console Air / CLI (not this adapter).
 * Two hard limits on top of the hub ledger: the SDL pricing ceiling (providers cannot bid above it)
 * and runtimeLimitHours (Console closes the deployment itself).
 * UNVERIFIED: the uact-per-block ↔ USD/hour conversion (assumes 1 ACT ≈ 1 USD and AKASH_BLOCKS_PER_HOUR=600).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { envOf, jsonRequest, keyFrom, notConfigured } from "./http"
import { tunnelCommandFor, type CreatePodRequest, type GpuOffer, type PodHandle, type PodProvider, type ProviderHooks, type ProviderResult, type ProviderStatus } from "./types"

export const AKASH_KEY_ENV = "AKASH_API_KEY"
const BASE = "https://console-api.akash.network"
export const AKASH_DEFAULT_IMAGE = "nvidia/cuda:12.4.1-runtime-ubuntu22.04"

function blocksPerHour(env: Record<string, string | undefined>): number {
  const n = Number(env.AKASH_BLOCKS_PER_HOUR)
  return Number.isFinite(n) && n > 0 ? n : 600
}

export function usdHourToUactPerBlock(usdPerHour: number, env: Record<string, string | undefined> = process.env): number {
  return Math.ceil((usdPerHour * 1_000_000) / blocksPerHour(env))
}
export function uactPerBlockToUsdHour(amount: number, env: Record<string, string | undefined> = process.env): number {
  return Math.round(((amount * blocksPerHour(env)) / 1_000_000) * 10000) / 10000
}

function safeModel(m: string): string {
  return m.toLowerCase().replace(/[^a-z0-9-]/g, "")
}

/** SDL with exactly one exposed port (22 → global, key-only SSH) and a hard pricing ceiling. */
export function akashSdl(req: CreatePodRequest, env: Record<string, string | undefined> = process.env): string {
  const model = safeModel(req.offerId)
  if (!model) throw new Error("Akash offerId must be a GPU model name, e.g. h100, a100, rtx4090")
  const key = (req.sshPublicKey || env.POD_SSH_PUBLIC_KEY || "").trim()
  if (!/^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256) [A-Za-z0-9+/=]+( [^\n"'`$\\]*)?$/.test(key)) {
    throw new Error("Akash pods need an SSH public key (POD_SSH_PUBLIC_KEY or sshPublicKey) — password SSH is never enabled")
  }
  const denom = (env.AKASH_DENOM || "uact").trim()
  const ceiling = usdHourToUactPerBlock(req.usdPerHour, env)
  const units = Math.max(1, Math.min(8, req.gpuCount ?? 1))
  const image = req.image || env.POD_IMAGE_AKASH || AKASH_DEFAULT_IMAGE
  const boot = [
    "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openssh-server curl >/dev/null",
    "mkdir -p /root/.ssh /run/sshd && printf '%s\\n' \"$SSH_PUBKEY\" > /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys",
    "sed -i 's/^#\\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config",
    "(curl -fsSL https://ollama.com/install.sh | sh) && (OLLAMA_HOST=127.0.0.1:11434 nohup ollama serve >/var/log/ollama.log 2>&1 &)",
    "exec /usr/sbin/sshd -D",
  ].join(" && ")
  const lines = [
    'version: "2.0"',
    "services:",
    "  app:",
    `    image: ${image}`,
    "    command:",
    '      - "bash"',
    '      - "-c"',
    `    args:`,
    `      - ${JSON.stringify(boot)}`,
    "    env:",
    `      - ${JSON.stringify(`SSH_PUBKEY=${key}`)}`,
    "    expose:",
    "      - port: 22",
    "        as: 22",
    "        proto: tcp",
    "        to:",
    "          - global: true",
    "profiles:",
    "  compute:",
    "    app:",
    "      resources:",
    "        cpu:",
    "          units: 8",
    "        memory:",
    "          size: 32Gi",
    "        storage:",
    `          size: ${Math.max(20, Math.min(500, req.diskGb ?? 100))}Gi`,
    "        gpu:",
    `          units: ${units}`,
    "          attributes:",
    "            vendor:",
    "              nvidia:",
    `                - model: ${model}`,
    "  placement:",
    "    dcloud:",
    "      pricing:",
    "        app:",
    `          denom: ${denom}`,
    `          amount: ${ceiling * units}`,
    "deployment:",
    "  app:",
    "    dcloud:",
    "      profile: app",
    "      count: 1",
    "",
  ]
  return lines.join("\n")
}

interface AkBid {
  bid?: { id?: { dseq: string; gseq: number; oseq: number; provider: string }; bid_id?: { dseq: string; gseq: number; oseq: number; provider: string }; price?: { denom: string; amount: string }; state?: string }
}

function bidId(b: AkBid) {
  return b.bid?.id ?? b.bid?.bid_id ?? null
}

export function pickBid(bids: AkBid[], ceilingAmount: number): AkBid | null {
  const open = bids.filter((b) => bidId(b) && (b.bid?.state ?? "open") === "open" && Number(b.bid?.price?.amount) <= ceilingAmount)
  open.sort((a, b) => Number(a.bid?.price?.amount) - Number(b.bid?.price?.amount))
  return open[0] ?? null
}

/** Parse /v1/gpu-prices tolerantly: [{ model, vendor, ram, price: { avg|weightedAverage } }] */
export function parseGpuPrices(j: unknown, want?: string): GpuOffer[] {
  const root = (j && typeof j === "object" ? j : {}) as Record<string, unknown>
  const arr = (Array.isArray(root.models) ? root.models : Array.isArray(root.data) ? root.data : Array.isArray(j) ? j : []) as Array<Record<string, unknown>>
  const out: GpuOffer[] = []
  for (const m of arr) {
    const model = String(m.model ?? m.name ?? "")
    const price = (m.price ?? {}) as Record<string, unknown>
    const avg = Number(price.weightedAverage ?? price.avg ?? price.med ?? NaN)
    if (!model || !Number.isFinite(avg) || avg <= 0) continue
    if (want && !model.toLowerCase().includes(want.toLowerCase())) continue
    const ram = String(m.ram ?? "")
    out.push({ provider: "akash", offerId: safeModel(model), gpu: `${String(m.vendor ?? "nvidia")} ${model}${ram ? ` ${ram}` : ""}`.trim(), vramGb: Number.parseInt(ram, 10) || null, count: 1, usdPerHour: Math.round(avg * 10000) / 10000, kind: "market-avg" })
  }
  return out.sort((a, b) => a.usdPerHour - b.usdPerHour)
}

function hdr(key: string) {
  return { "x-api-key": key }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const akashProvider: PodProvider = {
  id: "akash",
  label: "Akash Network (decentralized, Console API)",
  keyEnv: AKASH_KEY_ENV,

  async status(hooks?: ProviderHooks): Promise<ProviderStatus> {
    const key = keyFrom(hooks, AKASH_KEY_ENV)
    const base: ProviderStatus = { id: "akash", label: this.label, keyEnv: AKASH_KEY_ENV, keyPresent: !!key, state: "not_configured", note: "set AKASH_API_KEY (console.akash.network → Settings → API Keys) and POD_SSH_PUBLIC_KEY. Console credits by card (or self-custody AKT/ACT via Console Air)." }
    if (!key) return base
    const r = await jsonRequest<unknown>(`${BASE}/v1/deployments?limit=1`, { headers: hdr(key) }, hooks)
    if (!r.ok) return { ...base, state: "error", note: "key present but deployments call failed", error: r.error }
    return { ...base, state: "ready", note: "ready — SDL exposes only 22/tcp, pricing ceiling + runtimeLimitHours enforced by the network/Console" }
  },

  async offers(opts, hooks): Promise<ProviderResult<GpuOffer[]>> {
    const r = await jsonRequest<unknown>(`${BASE}/v1/gpu-prices`, {}, hooks)
    if (!r.ok) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: parseGpuPrices(r.data, opts.gpu).slice(0, opts.limit ?? 25) }
  },

  async create(req, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, AKASH_KEY_ENV)
    if (!key) return notConfigured(AKASH_KEY_ENV)
    const env = envOf(hooks)
    let sdl: string
    try {
      sdl = akashSdl(req, env)
    } catch (e) {
      return { ok: false, status: "error", error: (e as Error).message }
    }
    const d = await jsonRequest<{ data?: { dseq?: string } }>(`${BASE}/v1/deployments`, { method: "POST", headers: hdr(key), body: { data: { sdl, runtimeLimitHours: req.maxHours } } }, hooks)
    const dseq = d.data?.data?.dseq
    if (!d.ok || !dseq) return { ok: false, status: "error", error: d.error ?? "no dseq", httpStatus: d.httpStatus }
    const ceiling = usdHourToUactPerBlock(req.usdPerHour, env) * Math.max(1, Math.min(8, req.gpuCount ?? 1))
    const deadline = Date.now() + Number(env.AKASH_BID_WAIT_MS || 90_000)
    let chosen: AkBid | null = null
    while (!chosen && Date.now() < deadline) {
      await sleep(5000)
      const b = await jsonRequest<{ data?: AkBid[] }>(`${BASE}/v1/bids?dseq=${encodeURIComponent(dseq)}`, { headers: hdr(key) }, hooks)
      if (b.ok) chosen = pickBid(b.data?.data ?? [], ceiling)
    }
    if (!chosen) {
      await jsonRequest(`${BASE}/v1/deployments/${encodeURIComponent(dseq)}`, { method: "DELETE", headers: hdr(key) }, hooks)
      return { ok: false, status: "error", error: `no bid at or under the ceiling within the wait window — deployment ${dseq} closed` }
    }
    const id = bidId(chosen)!
    const l = await jsonRequest<unknown>(`${BASE}/v1/leases`, { method: "POST", headers: hdr(key), body: { leases: [{ dseq: id.dseq, gseq: id.gseq, oseq: id.oseq, provider: id.provider }] } }, hooks)
    if (!l.ok) {
      await jsonRequest(`${BASE}/v1/deployments/${encodeURIComponent(dseq)}`, { method: "DELETE", headers: hdr(key) }, hooks)
      return { ok: false, status: "error", error: `lease failed (${l.error}) — deployment ${dseq} closed`, httpStatus: l.httpStatus }
    }
    const usd = uactPerBlockToUsdHour(Number(chosen.bid?.price?.amount), env)
    return { ok: true, status: "complete", data: { provider: "akash", podId: dseq, status: "leased", usdPerHour: usd, ssh: null, tunnelCommand: null } }
  },

  async get(podId, hooks): Promise<ProviderResult<PodHandle>> {
    const key = keyFrom(hooks, AKASH_KEY_ENV)
    if (!key) return notConfigured(AKASH_KEY_ENV)
    const r = await jsonRequest<{ data?: Record<string, unknown> }>(`${BASE}/v1/deployments/${encodeURIComponent(podId)}`, { headers: hdr(key) }, hooks)
    if (!r.ok || !r.data?.data) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    const data = r.data.data
    const text = JSON.stringify(data)
    // forwarded port 22 → { host, externalPort }
    const m = text.match(/"host"\s*:\s*"([^"]+)"[^}]*"port"\s*:\s*22[^}]*"externalPort"\s*:\s*(\d+)/) || text.match(/"port"\s*:\s*22[^}]*"externalPort"\s*:\s*(\d+)[^}]*"host"\s*:\s*"([^"]+)"/)
    let ssh: PodHandle["ssh"] = null
    if (m) ssh = /^\d+$/.test(m[1]) ? { host: m[2], port: Number(m[1]), user: "root" } : { host: m[1], port: Number(m[2]), user: "root" }
    const state = String((data.deployment as Record<string, unknown> | undefined)?.state ?? "unknown")
    return { ok: true, status: "complete", data: { provider: "akash", podId, status: state, usdPerHour: 0, ssh, tunnelCommand: tunnelCommandFor(ssh) } }
  },

  async destroy(podId, hooks): Promise<ProviderResult<{ destroyed: true }>> {
    const key = keyFrom(hooks, AKASH_KEY_ENV)
    if (!key) return notConfigured(AKASH_KEY_ENV)
    const r = await jsonRequest<unknown>(`${BASE}/v1/deployments/${encodeURIComponent(podId)}`, { method: "DELETE", headers: hdr(key) }, hooks)
    if (!r.ok && r.httpStatus !== 404) return { ok: false, status: "error", error: r.error, httpStatus: r.httpStatus }
    return { ok: true, status: "complete", data: { destroyed: true } }
  },
}
