/**
 * Scoped hub credentials (N6, Heimdall deep map 2026-11-27: "one credential is every role").
 *
 *   principal  env var              scopes
 *   hub        HUB_API_TOKEN        api, request      UI, agents, paired phone
 *   minter     HUB_MINT_TOKEN       api, mint         mints Commander tokens (/api/commander/token)
 *   approver   HUB_APPROVER_TOKEN   api, approve      decides SHDL approvals, containment overrides
 *
 * A minting credential can never approve and vice versa. The three values must be distinct;
 * if any two match, every scoped check fails closed (503 token_scopes_not_distinct).
 * A scope whose token is unset fails closed (503 <scope>_token_not_configured).
 * Self-approval: approvals record the requesting principal and refuse a decider with the same id.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import { NextResponse } from "next/server"
import { extractHubToken, getConfiguredHubToken } from "@/lib/security/api-auth"
import { recordFailedApiAuth, recordIdsThreat } from "@/lib/security/ids-status"

export type HubScope = "api" | "request" | "mint" | "approve"
export type PrincipalId = "hub" | "minter" | "approver"
export interface Principal {
  id: PrincipalId
  scopes: HubScope[]
  /** short, non-reversible fingerprint for logs */
  fp: string
}

const SCOPES: Record<PrincipalId, HubScope[]> = {
  hub: ["api", "request"],
  minter: ["api", "mint"],
  approver: ["api", "approve"],
}

function clean(v: string | undefined): string | null {
  const t = v?.trim() || ""
  if (!t || t.includes("placeholder") || t.length < 16) return null
  return t
}

function configured(): Record<PrincipalId, string | null> {
  return {
    hub: getConfiguredHubToken(),
    minter: clean(process.env.HUB_MINT_TOKEN),
    approver: clean(process.env.HUB_APPROVER_TOKEN),
  }
}

function digest(s: string): Buffer {
  return crypto.createHash("sha256").update(s).digest()
}

export function scopesDistinct(): boolean {
  const vals = Object.values(configured()).filter((v): v is string => v !== null)
  return new Set(vals).size === vals.length
}

/** Identify which principal (if any) the presented token belongs to. Constant-time per compare. */
export function identifyPrincipal(req: Request): Principal | null {
  const presented = extractHubToken(req)
  if (!presented) return null
  const p = digest(presented)
  const conf = configured()
  let found: Principal | null = null
  for (const id of Object.keys(conf) as PrincipalId[]) {
    const v = conf[id]
    if (v && crypto.timingSafeEqual(p, digest(v)) && !found) {
      found = { id, scopes: SCOPES[id], fp: digest(v).toString("hex").slice(0, 12) }
    }
  }
  return found
}

/**
 * Require a credential carrying `scope`. Returns { principal } or { denied: NextResponse }.
 */
export function requireScopedToken(
  req: Request,
  scope: "mint" | "approve" | "request",
  surface: string,
): { principal: Principal; denied?: undefined } | { denied: NextResponse; principal?: undefined } {
  const conf = configured()
  if (!scopesDistinct()) {
    return { denied: NextResponse.json({ ok: false, error: "token_scopes_not_distinct", detail: "HUB_API_TOKEN, HUB_MINT_TOKEN and HUB_APPROVER_TOKEN must all differ." }, { status: 503 }) }
  }
  const owner: PrincipalId = scope === "mint" ? "minter" : scope === "approve" ? "approver" : "hub"
  if (!conf[owner]) {
    return { denied: NextResponse.json({ ok: false, error: `${scope}_token_not_configured`, surface }, { status: 503 }) }
  }
  const principal = identifyPrincipal(req)
  if (!principal) {
    recordFailedApiAuth(`${surface}:bad_token`)
    recordIdsThreat({ severity: "medium", source: "api-auth", message: `Unauthorized ${scope} attempt on ${surface}`, blocked: true })
    return { denied: NextResponse.json({ ok: false, error: "unauthorized", surface }, { status: 401 }) }
  }
  if (!principal.scopes.includes(scope)) {
    recordIdsThreat({ severity: "high", source: "api-auth", message: `Principal ${principal.id} lacks scope ${scope} on ${surface}`, blocked: true })
    return { denied: NextResponse.json({ ok: false, error: "insufficient_scope", need: scope, have: principal.id, surface }, { status: 403 }) }
  }
  return { principal }
}

/** Self-approval guard shared by every approval primitive. */
export function isSelfApproval(requestedBy: string | null | undefined, decidedBy: string | null | undefined): boolean {
  if (!requestedBy || !decidedBy) return false
  return requestedBy === decidedBy
}
