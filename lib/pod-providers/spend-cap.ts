/**
 * Pod spend gate + hard cap ledger (G18, 2026-11-29).
 *
 * Same allow-file contract as the overflow ladder spend gate (lib/overflow-ladder/spend-gate.ts):
 *   default mode free_only — creating ANY paid pod is refused unless the allow file
 *   (SPEND_GATE_FILE or ./local-data/spend-gate.allow) exists, contains `i-approve-spend`,
 *   is not expired (`expires=`), and carries `budget_usd=` > 0.
 * The pod path is stricter than the ladder: a budget is REQUIRED (no budget → no pods).
 * Effective cap = min(budget_usd, POD_SPEND_CAP_USD if set).
 *
 * Ledger (POD_LEDGER_FILE or ./local-data/pod-ledger.json): every create reserves
 * usdPerHour × maxHours up front. Committed = Σ open reservations + Σ settled actual cost.
 * A create is refused if committed + new reservation > cap. Pods past their deadline are reaped
 * (destroyed) by reapExpired(). The ledger holds no secrets.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import type { ProviderHooks, ProviderId } from "./types"

export interface PodGate {
  approved: boolean
  budgetUsd: number | null
  envCapUsd: number | null
  capUsd: number | null
  gateFile: string
  expiresAt: string | null
  reason: string
}

export interface LedgerEntry {
  provider: ProviderId
  podId: string
  label: string
  usdPerHour: number
  maxHours: number
  reservedUsd: number
  createdAt: string
  deadline: string
  closedAt: string | null
  actualUsd: number | null
}

export interface Ledger {
  version: 1
  entries: LedgerEntry[]
}

function envOf(h?: ProviderHooks) {
  return h?.env ?? process.env
}

export function gateFilePath(h?: ProviderHooks): string {
  const e = envOf(h).SPEND_GATE_FILE?.trim()
  return e || path.join(h?.cwd ?? process.cwd(), "local-data", "spend-gate.allow")
}

export function ledgerPath(h?: ProviderHooks): string {
  const e = envOf(h).POD_LEDGER_FILE?.trim()
  return e || path.join(h?.cwd ?? process.cwd(), "local-data", "pod-ledger.json")
}

function num(v: string | undefined): number | null {
  if (!v || !v.trim()) return null
  const n = Number(v.trim())
  return Number.isFinite(n) ? n : null
}

export function readPodGate(h?: ProviderHooks): PodGate {
  const gateFile = gateFilePath(h)
  const now = h?.now ? h.now() : Date.now()
  let text: string | null = null
  try {
    text = fs.readFileSync(gateFile, "utf8")
  } catch {
    text = null
  }
  const lower = (text ?? "").toLowerCase()
  const phrase = lower.includes("i-approve-spend") || lower.includes("allow_spend")
  const b = lower.match(/budget_usd\s*=\s*([0-9]+(?:\.[0-9]+)?)/)
  const budgetUsd = b ? Number(b[1]) : null
  const ex = (text ?? "").match(/expires\s*=\s*([0-9T:\-+.Z]+)/i)
  const expiresAt = ex ? ex[1] : null
  const expMs = expiresAt ? Date.parse(expiresAt) : NaN
  const expired = expiresAt != null && (!Number.isFinite(expMs) || expMs < now)
  const envCapUsd = num(envOf(h).POD_SPEND_CAP_USD)

  let reason = ""
  let approved = false
  if (text == null) reason = `free_only: no allow file at ${gateFile} — pod creation blocked`
  else if (!phrase) reason = "free_only: allow file lacks i-approve-spend — pod creation blocked"
  else if (expired) reason = `free_only: allow file expired (${expiresAt}) — pod creation blocked`
  else if (budgetUsd == null || budgetUsd <= 0) reason = "free_only: allow file has no budget_usd>0 — pods require a hard cap"
  else if (envCapUsd != null && envCapUsd <= 0) reason = "free_only: POD_SPEND_CAP_USD is 0 — pod creation blocked"
  else {
    approved = true
    reason = "approved"
  }
  const capUsd = approved ? Math.min(budgetUsd as number, envCapUsd ?? Infinity) : null
  if (approved) reason = `approved: cap $${(capUsd as number).toFixed(2)} (budget_usd=${budgetUsd}${envCapUsd != null ? `, POD_SPEND_CAP_USD=${envCapUsd}` : ""})`
  return { approved, budgetUsd, envCapUsd, capUsd, gateFile, expiresAt, reason }
}

export function loadLedger(h?: ProviderHooks): Ledger {
  try {
    const j = JSON.parse(fs.readFileSync(ledgerPath(h), "utf8")) as Ledger
    if (j && Array.isArray(j.entries)) return { version: 1, entries: j.entries }
  } catch {
    /* empty ledger */
  }
  return { version: 1, entries: [] }
}

export function saveLedger(l: Ledger, h?: ProviderHooks): void {
  const p = ledgerPath(h)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, p)
}

export function committedUsd(l: Ledger): number {
  let sum = 0
  for (const e of l.entries) sum += e.closedAt ? (e.actualUsd ?? e.reservedUsd) : e.reservedUsd
  return Math.round(sum * 10000) / 10000
}

export interface CapDecision {
  allowed: boolean
  reason: string
  reserveUsd: number
  committedUsd: number
  capUsd: number | null
  remainingUsd: number | null
}

export const MAX_HOURS_LIMIT = 72

export function checkCreate(usdPerHour: number, maxHours: number, h?: ProviderHooks): CapDecision {
  const gate = readPodGate(h)
  const ledger = loadLedger(h)
  const committed = committedUsd(ledger)
  const reserve = Math.round(usdPerHour * maxHours * 10000) / 10000
  const base = { reserveUsd: reserve, committedUsd: committed, capUsd: gate.capUsd, remainingUsd: gate.capUsd != null ? Math.max(0, gate.capUsd - committed) : null }
  if (!Number.isFinite(usdPerHour) || usdPerHour <= 0) return { ...base, allowed: false, reason: "usdPerHour must be a positive price from a live offer" }
  if (!Number.isFinite(maxHours) || maxHours <= 0 || maxHours > MAX_HOURS_LIMIT) return { ...base, allowed: false, reason: `maxHours must be in (0, ${MAX_HOURS_LIMIT}]` }
  if (!gate.approved) return { ...base, allowed: false, reason: `spend_gate ${gate.reason}` }
  if (committed + reserve > (gate.capUsd as number) + 1e-9) {
    return { ...base, allowed: false, reason: `hard cap: committed $${committed.toFixed(2)} + reserve $${reserve.toFixed(2)} > cap $${(gate.capUsd as number).toFixed(2)}` }
  }
  return { ...base, allowed: true, reason: gate.reason }
}

export function recordCreate(e: Omit<LedgerEntry, "reservedUsd" | "createdAt" | "deadline" | "closedAt" | "actualUsd">, h?: ProviderHooks): LedgerEntry {
  const now = h?.now ? h.now() : Date.now()
  const entry: LedgerEntry = {
    ...e,
    reservedUsd: Math.round(e.usdPerHour * e.maxHours * 10000) / 10000,
    createdAt: new Date(now).toISOString(),
    deadline: new Date(now + e.maxHours * 3_600_000).toISOString(),
    closedAt: null,
    actualUsd: null,
  }
  const l = loadLedger(h)
  l.entries.push(entry)
  saveLedger(l, h)
  return entry
}

/** Settle an entry: actual = hours elapsed (capped at maxHours) × rate. */
export function recordClose(provider: ProviderId, podId: string, h?: ProviderHooks): LedgerEntry | null {
  const now = h?.now ? h.now() : Date.now()
  const l = loadLedger(h)
  const e = l.entries.find((x) => x.provider === provider && x.podId === podId && !x.closedAt)
  if (!e) return null
  const hours = Math.min(e.maxHours, Math.max(0, (now - Date.parse(e.createdAt)) / 3_600_000))
  e.closedAt = new Date(now).toISOString()
  e.actualUsd = Math.round(hours * e.usdPerHour * 10000) / 10000
  saveLedger(l, h)
  return e
}

export function openEntries(h?: ProviderHooks): LedgerEntry[] {
  return loadLedger(h).entries.filter((e) => !e.closedAt)
}

export function expiredEntries(h?: ProviderHooks): LedgerEntry[] {
  const now = h?.now ? h.now() : Date.now()
  return openEntries(h).filter((e) => Date.parse(e.deadline) <= now)
}
