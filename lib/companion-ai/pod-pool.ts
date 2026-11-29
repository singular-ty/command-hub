/**
 * Companion AI — multi-account pod pool (off-box compute for bigger models, LoRA jobs, lab VMs).
 *
 * Accounts are ONLY keys the operator supplies (no signups, no free-tier farming). Stored in
 * local-data/companion/pod-accounts.json (chmod 600, git-ignored); keys are never returned by any API.
 * The env keys already in .env.local (RUNPOD_API_KEY / VAST_API_KEY / AKASH_API_KEY) count as the "env" account.
 * Every create goes through lib/pod-providers gatedCreate (spend gate free_only by default + hard-cap ledger +
 * max-hours auto-teardown via reapExpired). Pods are tunnel-only (SSH 22 + ssh -L), never public ports.
 * Note: RunPod has no standing free GPU tier; "free" here means promo credits / free trials the operator holds.
 */
import fs from "node:fs"
import path from "node:path"
import { gatedCreate, gatedDestroy, podsStatus, providerOf, readPodGate, reapExpired, type ProviderId } from "@/lib/pod-providers"
import { companionDataDir } from "./config"
import { safeAudit } from "./permissions"

const KEY_ENV: Record<ProviderId, string> = { runpod: "RUNPOD_API_KEY", vast: "VAST_API_KEY", akash: "AKASH_API_KEY" }
interface Account {
  id: string
  provider: ProviderId
  key: string
  label?: string
  addedAt: string
}

function file() {
  return path.join(companionDataDir(), "pod-accounts.json")
}
function readAccounts(): Account[] {
  try {
    return (JSON.parse(fs.readFileSync(file(), "utf8")).accounts ?? []) as Account[]
  } catch {
    return []
  }
}
function writeAccounts(a: Account[]) {
  fs.mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file(), JSON.stringify({ accounts: a }, null, 2), { mode: 0o600 })
}

export function addAccount(provider: ProviderId, key: string, label?: string) {
  if (!KEY_ENV[provider]) return { ok: false as const, error: "provider must be runpod | vast | akash" }
  const k = String(key ?? "").trim()
  if (k.length < 12) return { ok: false as const, error: "key looks too short" }
  const a = readAccounts()
  const id = `${provider}-${a.filter((x) => x.provider === provider).length + 1}`
  a.push({ id, provider, key: k, label: label?.slice(0, 40), addedAt: new Date().toISOString() })
  writeAccounts(a)
  safeAudit("pod_account_add", { id, provider })
  return { ok: true as const, id }
}
export function removeAccount(id: string) {
  const a = readAccounts()
  const n = a.filter((x) => x.id !== id)
  writeAccounts(n)
  safeAudit("pod_account_remove", { id })
  return { ok: n.length < a.length }
}

/** All accounts (env + file) as provider hooks; keys stay server-side. */
function pool(): Array<{ id: string; provider: ProviderId; env: Record<string, string | undefined> }> {
  const out: Array<{ id: string; provider: ProviderId; env: Record<string, string | undefined> }> = []
  for (const p of Object.keys(KEY_ENV) as ProviderId[]) if (process.env[KEY_ENV[p]]?.trim()) out.push({ id: `${p}-env`, provider: p, env: process.env })
  for (const a of readAccounts()) out.push({ id: a.id, provider: a.provider, env: { ...process.env, [KEY_ENV[a.provider]]: a.key } })
  return out
}

export function listAccounts() {
  return pool().map((x) => ({ id: x.id, provider: x.provider }))
}

export async function poolStatus() {
  const reaped = await reapExpired().catch(() => [])
  return { gate: readPodGate(), accounts: listAccounts(), providers: await podsStatus().catch(() => null), reaped, note: "RunPod has no standing free GPU tier; free = promo credits/trials you hold. free_only refuses paid offers." }
}

/** Ladder: query every pooled account for offers, cheapest first. */
export async function poolOffers(gpu?: string, limit = 12) {
  const all: Array<{ account: string; provider: ProviderId; offerId: string; gpu: string; vramGb: number | null; usdPerHour: number; kind: string }> = []
  const errors: Record<string, string> = {}
  for (const acc of pool()) {
    const p = providerOf(acc.provider)
    if (!p) continue
    const r = await p.offers({ gpu, limit: 10 }, { env: acc.env }).catch((e: Error) => ({ ok: false, error: e.message }) as { ok: false; error: string })
    if ((r as { ok: boolean }).ok && Array.isArray((r as { data?: unknown[] }).data)) {
      for (const o of (r as unknown as { data: Array<{ offerId: string; gpu: string; vramGb: number | null; usdPerHour: number; kind: string }> }).data)
        all.push({ account: acc.id, provider: acc.provider, offerId: o.offerId, gpu: o.gpu, vramGb: o.vramGb, usdPerHour: o.usdPerHour, kind: o.kind })
    } else errors[acc.id] = String((r as { error?: string }).error ?? "offers failed").slice(0, 120)
  }
  all.sort((a, b) => a.usdPerHour - b.usdPerHour)
  return { ok: all.length > 0, offers: all.slice(0, limit), errors }
}

export async function poolCreate(req: { account: string; offerId: string; usdPerHour: number; maxHours: number; label?: string }) {
  const acc = pool().find((x) => x.id === req.account)
  if (!acc) return { ok: false, error: "unknown_account" }
  const r = await gatedCreate(acc.provider, { offerId: req.offerId, usdPerHour: Number(req.usdPerHour), maxHours: Math.min(Number(req.maxHours) || 1, 4), label: (req.label ?? "companion-lab").slice(0, 60) }, { env: acc.env })
  safeAudit("pod_create", { account: acc.id, provider: acc.provider, offerId: req.offerId, usdPerHour: req.usdPerHour, maxHours: req.maxHours, ok: r.ok, error: (r as { error?: string }).error ?? null })
  return r
}

export async function poolDestroy(account: string, podId: string) {
  const acc = pool().find((x) => x.id === account)
  if (!acc) return { ok: false, error: "unknown_account" }
  const r = await gatedDestroy(acc.provider, podId, { env: acc.env })
  safeAudit("pod_destroy", { account, podId, ok: (r as { ok: boolean }).ok })
  return r
}
