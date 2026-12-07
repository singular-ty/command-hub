/**
 * Black Aurora Labs — invite-token types.
 * Real single-use / expiry / revoke invites for gated hub access + bundle download.
 * AURORA BLACK v2: codes are stored as hub-key HMAC hashes, links carry a hub-signed token.
 * HOLD_VYRNA_UNSYNC (shown in the UI as "Sync Hold").
 */

export type BlackAuroraMode = "bundle" | "github-private"

/** portal = tester download portal; operator = hub boot enrollment (create login + TOTP). */
export type InvitePurpose = "portal" | "operator"

export type InviteAuditEvent = {
  at: string
  action: "created" | "verified" | "downloaded" | "revoked" | "expired_check" | "denied" | "enrolled"
  detail?: string
  ipHash?: string
}

export type Invite = {
  /**
   * Legacy (v1) entries: the opaque invite code in plain text.
   * v2 entries: the public invite id (not the secret code). The code itself is never stored.
   */
  code: string
  /** v2: stable public id (8 hex). Absent on legacy entries. */
  id?: string
  /** v2: HMAC-SHA256(hub key, code). Absent on legacy entries. */
  codeHash?: string
  /** v2: invite purpose (default "portal"). */
  purpose?: InvitePurpose
  /** v2: role granted to an operator invite. */
  role?: "owner" | "operator"
  /** Operator note — who this invite is for (e.g. "teammate-1") */
  label: string
  /** Instructions shown after successful verify (install steps, welcome text) */
  instructions: string
  createdAt: string
  expiresAt: string | null
  maxUses: number
  uses: number
  revoked: boolean
  /** One-time download grant issued on verify; cleared after download or revoke */
  downloadGrant: string | null
  downloadGrantExpiresAt: string | null
  downloads: number
  redeemedBy: string | null
  redeemedAt: string | null
  /** v2: waiver acceptance timestamp (portal). */
  waiverAcceptedAt?: string | null
  audit: InviteAuditEvent[]
}

export type InvitePublicView = {
  /** Display handle: legacy code, or the v2 public id. */
  code: string
  id: string
  purpose: InvitePurpose
  role: "owner" | "operator" | null
  hashed: boolean
  label: string
  instructions: string
  expiresAt: string | null
  maxUses: number
  uses: number
  revoked: boolean
  downloads: number
  redeemedBy: string | null
  redeemedAt: string | null
  status: "active" | "exhausted" | "expired" | "revoked"
}

export type VerifyResult =
  | {
      ok: true
      code: string
      label: string
      instructions: string
      downloadGrant: string
      mode: BlackAuroraMode
      honesty: string
      purpose: InvitePurpose
    }
  | { ok: false; error: string; reason: "not_found" | "revoked" | "expired" | "exhausted" | "invalid" | "wrong_purpose" }
