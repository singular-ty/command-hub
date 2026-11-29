/**
 * Pod-provider registry + gated lifecycle (create → ledger → reap/destroy).
 * Order (cheapest/most-decentralized first is a UI choice; the ladder default is local first):
 *   runpod (Community Cloud) · vast (verified marketplace) · akash (decentralized)
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { akashProvider } from "./akash"
import { runpodProvider } from "./runpod"
import { checkCreate, expiredEntries, loadLedger, committedUsd, readPodGate, recordClose, recordCreate, type CapDecision } from "./spend-cap"
import { vastProvider } from "./vast"
import type { CreatePodRequest, PodHandle, PodProvider, ProviderHooks, ProviderId, ProviderResult } from "./types"

export * from "./types"
export { readPodGate, loadLedger, committedUsd, checkCreate } from "./spend-cap"

export const PROVIDERS: Record<ProviderId, PodProvider> = { runpod: runpodProvider, vast: vastProvider, akash: akashProvider }

export function providerOf(id: string): PodProvider | null {
  return (PROVIDERS as Record<string, PodProvider>)[id] ?? null
}

export async function podsStatus(hooks?: ProviderHooks) {
  const providers = await Promise.all(Object.values(PROVIDERS).map((p) => p.status(hooks)))
  const ledger = loadLedger(hooks)
  return {
    gate: readPodGate(hooks),
    committedUsd: committedUsd(ledger),
    open: ledger.entries.filter((e) => !e.closedAt),
    recent: ledger.entries.filter((e) => e.closedAt).slice(-10),
    providers,
    policy: {
      tunnelOnly: "only 22/tcp is exposed; Ollama binds 127.0.0.1:11434 in the pod and is reached via ssh -L",
      spend: "free_only default — creation needs the allow file with i-approve-spend + budget_usd; every create reserves price × maxHours against the cap",
      accounts: "one operator account per provider; no account rotation or free-tier farming",
    },
  }
}

export async function gatedCreate(providerId: ProviderId, req: CreatePodRequest, hooks?: ProviderHooks): Promise<ProviderResult<PodHandle> & { cap?: CapDecision }> {
  const p = PROVIDERS[providerId]
  const status = await p.status(hooks)
  if (status.state === "not_configured") return { ok: false, status: "not_configured", error: status.note }
  const cap = checkCreate(req.usdPerHour, req.maxHours, hooks)
  if (!cap.allowed) return { ok: false, status: "blocked", error: cap.reason, cap }
  const r = await p.create(req, hooks)
  if (!r.ok || !r.data) return { ...r, cap }
  const rate = Math.max(req.usdPerHour, r.data.usdPerHour || 0)
  recordCreate({ provider: providerId, podId: r.data.podId, label: req.label || "hub-pod", usdPerHour: rate, maxHours: req.maxHours }, hooks)
  return { ...r, cap }
}

export async function gatedDestroy(providerId: ProviderId, podId: string, hooks?: ProviderHooks) {
  const r = await PROVIDERS[providerId].destroy(podId, hooks)
  if (r.ok) recordClose(providerId, podId, hooks)
  return r
}

/** Destroy every pod past its deadline. Safe to call from a status poll or a scheduled job. */
export async function reapExpired(hooks?: ProviderHooks) {
  const out: Array<{ provider: ProviderId; podId: string; ok: boolean; error?: string }> = []
  for (const e of expiredEntries(hooks)) {
    const r = await gatedDestroy(e.provider, e.podId, hooks)
    out.push({ provider: e.provider, podId: e.podId, ok: r.ok, error: r.error })
  }
  return out
}
