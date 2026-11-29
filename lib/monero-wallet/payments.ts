/**
 * Monero payments: receive (fresh subaddress per purpose) and send with per-payment human approval.
 *
 * Send rules (all must pass):
 *  - XMR_SEND_CAP_PER_TX > 0 (default 0 → sending is disabled entirely)
 *  - amount ≤ XMR_SEND_CAP_PER_TX and today's sent + amount ≤ XMR_SEND_CAP_DAILY (default = per-tx cap)
 *  - a pending request is created first; it executes only when the operator approves it in the UI by
 *    re-typing the exact amount AND the last 6 characters of the destination address, within 15 min
 *  - routines/agents must never call approve; the hub UI is the only caller
 * Ledger: XMR_PAYMENTS_FILE or ./local-data/xmr-payments.json (no keys, no seed).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { atomicToXmr, validateXmrAddress, walletRpc, xmrToAtomic, type RpcResult, type WalletHooks } from "./rpc"

export type PaymentState = "pending" | "sent" | "rejected" | "expired" | "failed"

export interface PaymentRecord {
  id: string
  vendor: string
  memo: string
  address: string
  amountAtomic: string
  amountXmr: string
  state: PaymentState
  createdAt: string
  decidedAt: string | null
  txHash: string | null
  feeXmr: string | null
  error: string | null
}

const PENDING_TTL_MS = 15 * 60_000

function file(h?: WalletHooks) {
  const env = h?.env ?? process.env
  return env.XMR_PAYMENTS_FILE?.trim() || path.join(h?.cwd ?? process.cwd(), "local-data", "xmr-payments.json")
}
function nowOf(h?: WalletHooks) {
  return h?.now ? h.now() : Date.now()
}
export function loadPayments(h?: WalletHooks): PaymentRecord[] {
  try {
    const j = JSON.parse(fs.readFileSync(file(h), "utf8"))
    return Array.isArray(j) ? (j as PaymentRecord[]) : []
  } catch {
    return []
  }
}
function save(list: PaymentRecord[], h?: WalletHooks) {
  const p = file(h)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, p)
}

export interface Caps {
  perTxAtomic: bigint
  dailyAtomic: bigint
  enabled: boolean
}
export function readCaps(h?: WalletHooks): Caps {
  const env = h?.env ?? process.env
  const parse = (v: string | undefined) => {
    try {
      return v && v.trim() ? xmrToAtomic(v.trim()) : BigInt(0)
    } catch {
      return BigInt(0)
    }
  }
  const perTxAtomic = parse(env.XMR_SEND_CAP_PER_TX)
  const dailyRaw = parse(env.XMR_SEND_CAP_DAILY)
  const dailyAtomic = dailyRaw > BigInt(0) ? dailyRaw : perTxAtomic
  return { perTxAtomic, dailyAtomic, enabled: perTxAtomic > BigInt(0) }
}

function sentToday(list: PaymentRecord[], h?: WalletHooks): bigint {
  const day = new Date(nowOf(h)).toISOString().slice(0, 10)
  return list.filter((p) => p.state === "sent" && (p.decidedAt ?? "").startsWith(day)).reduce((s, p) => s + BigInt(p.amountAtomic), BigInt(0))
}

export function capCheck(amount: bigint, h?: WalletHooks, list = loadPayments(h)): { ok: boolean; reason: string } {
  const caps = readCaps(h)
  if (!caps.enabled) return { ok: false, reason: "sending disabled: set XMR_SEND_CAP_PER_TX > 0 to enable approved payments" }
  if (amount <= BigInt(0)) return { ok: false, reason: "amount must be > 0" }
  if (amount > caps.perTxAtomic) return { ok: false, reason: `over per-payment cap ${atomicToXmr(caps.perTxAtomic)} XMR` }
  const today = sentToday(list, h)
  if (today + amount > caps.dailyAtomic) return { ok: false, reason: `over daily cap: sent today ${atomicToXmr(today)} + ${atomicToXmr(amount)} > ${atomicToXmr(caps.dailyAtomic)} XMR` }
  return { ok: true, reason: "within caps" }
}

function expireStale(list: PaymentRecord[], h?: WalletHooks): boolean {
  let changed = false
  const now = nowOf(h)
  for (const p of list) {
    if (p.state === "pending" && now - Date.parse(p.createdAt) > PENDING_TTL_MS) {
      p.state = "expired"
      p.decidedAt = new Date(now).toISOString()
      changed = true
    }
  }
  return changed
}

export function requestPayment(input: { address: string; amountXmr: string; vendor: string; memo?: string }, h?: WalletHooks): { ok: boolean; error?: string; payment?: PaymentRecord } {
  const v = validateXmrAddress(input.address)
  if (!v.ok) return { ok: false, error: `invalid address: ${v.reason}` }
  let amount: bigint
  try {
    amount = xmrToAtomic(input.amountXmr)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const list = loadPayments(h)
  expireStale(list, h)
  const c = capCheck(amount, h, list)
  if (!c.ok) return { ok: false, error: c.reason }
  const rec: PaymentRecord = {
    id: crypto.randomUUID(),
    vendor: String(input.vendor || "unspecified").slice(0, 80),
    memo: String(input.memo || "").slice(0, 200),
    address: input.address.trim(),
    amountAtomic: amount.toString(),
    amountXmr: atomicToXmr(amount),
    state: "pending",
    createdAt: new Date(nowOf(h)).toISOString(),
    decidedAt: null,
    txHash: null,
    feeXmr: null,
    error: null,
  }
  list.push(rec)
  save(list, h)
  return { ok: true, payment: rec }
}

export function rejectPayment(id: string, h?: WalletHooks): { ok: boolean; error?: string } {
  const list = loadPayments(h)
  const p = list.find((x) => x.id === id)
  if (!p || p.state !== "pending") return { ok: false, error: "no pending payment with that id" }
  p.state = "rejected"
  p.decidedAt = new Date(nowOf(h)).toISOString()
  save(list, h)
  return { ok: true }
}

/** Human approval: typed amount + last 6 of address must match exactly. Then transfer via wallet RPC. */
export async function approvePayment(id: string, typed: { amountXmr: string; addressTail: string }, h?: WalletHooks): Promise<{ ok: boolean; error?: string; payment?: PaymentRecord }> {
  const list = loadPayments(h)
  if (expireStale(list, h)) save(list, h)
  const p = list.find((x) => x.id === id)
  if (!p) return { ok: false, error: "unknown payment id" }
  if (p.state !== "pending") return { ok: false, error: `payment is ${p.state}` }
  let typedAtomic: bigint
  try {
    typedAtomic = xmrToAtomic(typed.amountXmr)
  } catch {
    return { ok: false, error: "typed amount is not a valid XMR amount" }
  }
  if (typedAtomic.toString() !== p.amountAtomic) return { ok: false, error: "typed amount does not match the request" }
  if ((typed.addressTail || "").trim() !== p.address.slice(-6)) return { ok: false, error: "typed address tail does not match the request" }
  const c = capCheck(BigInt(p.amountAtomic), h, list)
  if (!c.ok) return { ok: false, error: c.reason }
  const r: RpcResult<{ tx_hash: string; fee: number | string }> = await walletRpc("transfer", { destinations: [{ amount: Number(p.amountAtomic) <= Number.MAX_SAFE_INTEGER ? Number(p.amountAtomic) : p.amountAtomic, address: p.address }], account_index: 0, priority: 0, get_tx_key: false }, h)
  p.decidedAt = new Date(nowOf(h)).toISOString()
  if (!r.ok || !r.result) {
    p.state = "failed"
    p.error = r.error ?? "transfer failed"
    save(list, h)
    return { ok: false, error: p.error, payment: p }
  }
  p.state = "sent"
  p.txHash = r.result.tx_hash
  p.feeXmr = atomicToXmr(BigInt(r.result.fee))
  save(list, h)
  return { ok: true, payment: p }
}

export async function walletStatus(h?: WalletHooks) {
  const caps = readCaps(h)
  const capsOut = { perTxXmr: atomicToXmr(caps.perTxAtomic), dailyXmr: atomicToXmr(caps.dailyAtomic), sendEnabled: caps.enabled }
  const v = await walletRpc<{ version: number }>("get_version", {}, h)
  if (!v.ok) return { state: v.status === "not_configured" ? "not_configured" : v.status === "refused" ? "refused" : "error", error: v.error, caps: capsOut }
  const b = await walletRpc<{ balance: number | string; unlocked_balance: number | string }>("get_balance", { account_index: 0 }, h)
  const a = await walletRpc<{ address: string }>("get_address", { account_index: 0 }, h)
  return {
    state: b.ok ? "ready" : "error",
    rpcVersion: v.result?.version ?? null,
    balanceXmr: b.ok ? atomicToXmr(BigInt(b.result!.balance)) : null,
    unlockedXmr: b.ok ? atomicToXmr(BigInt(b.result!.unlocked_balance)) : null,
    primaryAddress: a.ok ? a.result!.address : null,
    error: b.ok ? undefined : b.error,
    caps: capsOut,
  }
}

/** Fresh subaddress for each vendor/payment (unlinkable receive). */
export async function newReceiveAddress(label: string, h?: WalletHooks) {
  return walletRpc<{ address: string; address_index: number }>("create_address", { account_index: 0, label: String(label || "hub").slice(0, 60) }, h)
}
