/**
 * Server-side heal gate — replay BEFORE heal (F3 / T8), then a capability gate (F3 residual / N3).
 *
 *   1. recordReplay(proposal)  → deterministic simulated replay; stores { replayId, patchHash, passed }
 *   2. authorizeHeal(...)      → approved only if a PASSED unused replay exists for that exact
 *                                patch hash. The client-supplied action name is *looked up* in the
 *                                server-side heal-action registry; the gate then verifies the
 *                                resolved handler and the proposal's inferred capabilities, not the
 *                                name alone. A Commander token is skipped only for an allowlisted
 *                                read-only handler (genuine status reads) whose proposal is
 *                                side-effect free. Unknown, unregistered, or side-effecting
 *                                actions need a token minted for action "<canonical action>",
 *                                target "patch:<sha256>", ref "<replayId>" (single use) — the
 *                                same Commander-token primitive as before (no new auth scheme).
 *   3. On approval the replay record is marked used.
 * Ledger is in-memory (restart clears it → replay again). Server-only (node:crypto).
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import { canonicalAction, verifyCommanderToken } from "@/lib/security/commander-token"
import { resolveHealAction } from "./heal-actions"
import { simulateReplay, stableStringify } from "./Replay"

type ReplayRecord = { replayId: string; patchHash: string; passed: boolean; checks: Array<{ check: string; ok: boolean }>; atMs: number; used: boolean }
const LEDGER = new Map<string, ReplayRecord>()

export function patchHash(proposal: unknown): string {
  return crypto.createHash("sha256").update(stableStringify(proposal)).digest("hex")
}

export function resetHealGate() {
  LEDGER.clear()
}

export async function recordReplay(proposal: unknown): Promise<ReplayRecord> {
  const r = await simulateReplay(proposal)
  const rec: ReplayRecord = {
    replayId: r.replayResult.replayId,
    patchHash: patchHash(proposal),
    passed: r.replayResult.success,
    checks: r.replayResult.checks,
    atMs: Date.now(),
    used: false,
  }
  LEDGER.set(rec.replayId, rec)
  return rec
}

export function authorizeHeal(p: { action: string; proposal: unknown; commanderToken?: string | null; replayId?: string | null }) {
  const h = patchHash(p.proposal)
  const rec = p.replayId ? LEDGER.get(p.replayId) : undefined
  if (!rec || rec.patchHash !== h || !rec.passed) return { approved: false, error: "no_passed_replay", patchHash: h }
  if (rec.used) return { approved: false, error: "replay_already_used", patchHash: h }

  // Capability check runs *after* the replay-before-heal ordering (472a8f4) is enforced.
  const resolved = resolveHealAction(p.action, p.proposal)
  if (resolved.tokenExempt) {
    rec.used = true
    return {
      approved: true,
      error: null,
      patchHash: h,
      replayId: rec.replayId,
      reason: resolved.reason,
      handlerId: resolved.handler?.id ?? null,
      capabilities: resolved.capabilities,
    }
  }

  // Token path: same binding as Governor.authorize used to apply — action + patch target + replay ref.
  // We call verifyCommanderToken directly so a client-supplied "monitor" name cannot skip the
  // token via Governor's LOW_RISK_ACTIONS list (that is the N3 bypass).
  // F3 residual (c09557b verification): a token is bound to the RESOLVED HANDLER id when the
  // name resolves to one (e.g. "monitor.status_read"), and a read-only name can never carry a
  // token for a proposal that does not fit that handler — the operator must mint for the real,
  // mutating action name instead, so approving "monitor" cannot green-light a patch.
  if (resolved.named && !resolved.handler) {
    return {
      approved: false,
      error: "Commander approval required (read_only_name_cannot_authorize_mutation: resubmit under the mutating action name)",
      patchHash: h,
      handlerId: null,
      capabilities: resolved.capabilities,
      reason: resolved.reason,
    }
  }
  const act = resolved.handler ? resolved.handler.id : canonicalAction(p.action)
  let commander: { ok: boolean; error?: string } = { ok: false, error: "no_commander_token" }
  if (p.commanderToken) {
    commander = verifyCommanderToken(p.commanderToken, { action: act, target: `patch:${h}`, ref: rec.replayId })
  }
  if (!commander.ok) {
    return {
      approved: false,
      error: `Commander approval required (${commander.error ?? "denied"})`,
      patchHash: h,
      handlerId: resolved.handler?.id ?? null,
      capabilities: resolved.capabilities,
      reason: resolved.reason,
    }
  }
  rec.used = true
  return {
    approved: true,
    error: null,
    patchHash: h,
    replayId: rec.replayId,
    reason: "Approved by verified Commander token",
    handlerId: resolved.handler?.id ?? null,
    capabilities: resolved.capabilities,
  }
}
