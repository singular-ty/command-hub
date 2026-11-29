/**
 * Provider-agnostic GPU pod-node interface (phase 1 contract; providers are added by separate modules).
 *
 * Rules enforced here, not just documented:
 *   tunnel-only   a pod endpoint must be loopback, Docker host gateway, RFC1918/LAN (ssh -L), Tailscale CGNAT
 *                 (100.64.0.0/10) or *.ts.net, or HTTPS on a non-11434 port. Plain-HTTP public hosts and any public
 *                 host on :11434 are refused (never a public Ollama).
 *   spend gate    HARMONIC_SPEND_GATE=free_only (default): only providers with a declared cost of exactly 0 are used.
 *                 capped: needs HARMONIC_SPEND_CAP_USD > 0, a per-job operator approval flag, and est. spend under the cap.
 *                 Unknown cost counts as paid.
 * One operator-owned account per provider. No account pooling, burner accounts or free-tier stacking.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import { ollamaBase } from "@/lib/brain-hemisphere/embedder"
import { harmonicDataDir } from "./spiral"

export type PodStatus = { reachable: boolean; models: string[]; detail: string }
export interface PodProvider {
  id: string
  label: string
  kind: "local" | "pod"
  /** USD per hour; 0 = free; null = unknown (treated as paid). */
  costPerHourUsd: number | null
  /** Ollama-compatible base URL (/api/chat, /api/tags) or null when not configured. */
  ollamaUrl(): string | null
  status(): Promise<PodStatus>
}

export function validateTunnelUrl(raw: string | null | undefined): { ok: boolean; reason: string } {
  if (!raw) return { ok: false, reason: "no_endpoint" }
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { ok: false, reason: "invalid_url" }
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: "protocol_not_http" }
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  const port = u.port || (u.protocol === "https:" ? "443" : "80")
  const oct = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number)
  const loop = h === "localhost" || h === "::1" || h === "host.docker.internal" || (oct && oct[0] === 127)
  const lan = oct && (oct[0] === 10 || (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) || (oct[0] === 192 && oct[1] === 168))
  const tail = (oct && oct[0] === 100 && oct[1] >= 64 && oct[1] <= 127) || h.endsWith(".ts.net")
  if (loop) return { ok: true, reason: "loopback" }
  if (lan) return { ok: true, reason: "private_lan" }
  if (tail) return { ok: true, reason: "tailnet" }
  if (port === "11434") return { ok: false, reason: "public_11434_refused" }
  if (u.protocol !== "https:") return { ok: false, reason: "public_plain_http_refused" }
  return { ok: true, reason: "public_https" }
}

async function ollamaStatus(base: string | null, timeoutMs = 1500): Promise<PodStatus> {
  const v = validateTunnelUrl(base)
  if (!v.ok) return { reachable: false, models: [], detail: v.reason }
  try {
    const r = await fetch(`${base!.replace(/\/$/, "")}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!r.ok) return { reachable: false, models: [], detail: `HTTP ${r.status}` }
    const j = await r.json()
    return { reachable: true, models: (j?.models ?? []).map((m: any) => String(m.name)), detail: v.reason }
  } catch (e: any) {
    return { reachable: false, models: [], detail: String(e?.name || e?.message || e).slice(0, 80) }
  }
}

export function ollamaPod(id: string, label: string, kind: "local" | "pod", url: () => string | null, costPerHourUsd: number | null): PodProvider {
  return { id, label, kind, costPerHourUsd, ollamaUrl: url, status: () => ollamaStatus(url()) }
}

export type SpendDecision = { ok: boolean; reason: string; mode: "free_only" | "capped"; capUsd: number | null; spentUsd: number }

export class PodRegistry {
  private providers = new Map<string, PodProvider>()
  private spentUsd = 0
  constructor(readonly spendFile: string | null = path.join(harmonicDataDir(), "spend.json")) {
    try {
      if (spendFile) this.spentUsd = Number(JSON.parse(fs.readFileSync(spendFile, "utf8")).spentUsd) || 0
    } catch {
      /* none */
    }
  }
  register(p: PodProvider) {
    this.providers.set(p.id, p)
  }
  unregister(id: string) {
    return this.providers.delete(id)
  }
  get(id: string) {
    return this.providers.get(id) ?? null
  }
  list() {
    return [...this.providers.values()]
  }
  mode(): "free_only" | "capped" {
    const m = (process.env.HARMONIC_SPEND_GATE || process.env.SPEND_GATE_MODE || "").trim().toLowerCase()
    return m === "capped" ? "capped" : "free_only"
  }
  /** Ladder order from PODS_LADDER (default local-ollama first); unknown rung names are reported, never invented. */
  ladder(): Array<{ rung: string; registered: boolean }> {
    const names = (process.env.PODS_LADDER?.trim() || "local-ollama").split(",").map((x) => x.trim()).filter(Boolean)
    return names.map((rung) => ({ rung, registered: this.providers.has(rung) }))
  }
  /** First rung that is registered, passes the tunnel + spend gates, and reports reachable. */
  async pickRung(job: { estUsd?: number | null; operatorApproved?: boolean } = {}) {
    const tried: Array<{ rung: string; reason: string }> = []
    for (const { rung, registered } of this.ladder()) {
      if (!registered) { tried.push({ rung, reason: "not_registered" }); continue }
      const gate = this.authorize(rung, job)
      if (!gate.ok) { tried.push({ rung, reason: gate.reason }); continue }
      const st = await this.get(rung)!.status()
      if (!st.reachable) { tried.push({ rung, reason: `unreachable:${st.detail}` }); continue }
      return { rung, tried }
    }
    return { rung: null, tried }
  }
  capUsd(): number | null {
    const n = Number(process.env.HARMONIC_SPEND_CAP_USD)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  /** Decide whether a job on provider `id` may run. estUsd = expected cost of this job. */
  authorize(id: string, job: { estUsd?: number | null; operatorApproved?: boolean } = {}): SpendDecision {
    const p = this.get(id)
    const base = { mode: this.mode(), capUsd: this.capUsd(), spentUsd: this.spentUsd }
    if (!p) return { ok: false, reason: "unknown_provider", ...base }
    const tunnel = validateTunnelUrl(p.ollamaUrl())
    if (!tunnel.ok) return { ok: false, reason: `tunnel_rule:${tunnel.reason}`, ...base }
    if (p.costPerHourUsd === 0) return { ok: true, reason: "free_provider", ...base }
    if (base.mode === "free_only") return { ok: false, reason: p.costPerHourUsd == null ? "free_only:unknown_cost" : "free_only:paid_provider", ...base }
    if (!base.capUsd) return { ok: false, reason: "capped:no_cap_set", ...base }
    if (!job.operatorApproved) return { ok: false, reason: "capped:operator_approval_required", ...base }
    const est = job.estUsd ?? null
    if (est == null) return { ok: false, reason: "capped:estimate_required", ...base }
    if (this.spentUsd + est > base.capUsd) return { ok: false, reason: "capped:over_cap", ...base }
    return { ok: true, reason: "capped:approved", ...base }
  }
  recordSpend(usd: number) {
    if (!(usd > 0)) return
    this.spentUsd += usd
    if (!this.spendFile) return
    fs.mkdirSync(path.dirname(this.spendFile), { recursive: true, mode: 0o700 })
    fs.writeFileSync(this.spendFile, JSON.stringify({ spentUsd: this.spentUsd, updatedAt: new Date().toISOString() }), { mode: 0o600 })
  }
  async describe() {
    return Promise.all(
      this.list().map(async (p) => ({
        id: p.id,
        label: p.label,
        kind: p.kind,
        costPerHourUsd: p.costPerHourUsd,
        tunnel: validateTunnelUrl(p.ollamaUrl()).reason,
        status: await p.status(),
        spend: this.authorize(p.id),
      })),
    )
  }
}

/** Built-ins: the local Ollama (free), plus an operator tunnel from HARMONIC_POD_OLLAMA_URL when set. */
export function defaultPodRegistry(): PodRegistry {
  const reg = new PodRegistry()
  reg.register(ollamaPod("local-ollama", "Local Ollama (this machine's GPU)", "local", () => ollamaBase(), 0))
  const url = process.env.HARMONIC_POD_OLLAMA_URL?.trim()
  if (url) {
    const c = process.env.HARMONIC_POD_COST_PER_HOUR_USD?.trim()
    const cost = c === undefined || c === "" ? null : Number.isFinite(Number(c)) ? Number(c) : null
    reg.register(ollamaPod("env-tunnel", "Operator pod via tunnel (HARMONIC_POD_OLLAMA_URL)", "pod", () => url, cost))
  }
  // Bridge to lib/pod-providers (Runpod/Vast/Akash lifecycle, other worker): a running pod is reached through its
  // ssh -L tunnel on loopback (TUNNEL_LOCAL_PORT_DEFAULT 11435). Rungs are only registered when listed in PODS_LADDER;
  // cost comes from HARMONIC_POD_COST_PER_HOUR_USD_<ID> (unset = unknown = refused under free_only).
  const ladder = (process.env.PODS_LADDER ?? "").split(",").map((x) => x.trim())
  const port = Number(process.env.HARMONIC_POD_TUNNEL_PORT) || 11435
  for (const id of ["runpod", "vast", "akash"]) {
    if (!ladder.includes(id)) continue
    const c = process.env[`HARMONIC_POD_COST_PER_HOUR_USD_${id.toUpperCase()}`]?.trim()
    const cost = c ? (Number.isFinite(Number(c)) ? Number(c) : null) : null
    reg.register(ollamaPod(id, `${id} pod via ssh -L tunnel (127.0.0.1:${port})`, "pod", () => `http://127.0.0.1:${port}`, cost))
  }
  return reg
}
