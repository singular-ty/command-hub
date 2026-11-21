/**
 * Lawful-recon gate for Person & Place Recon (the modern, lawful successor to FBStalker/GeoStalker).
 *
 *   Stage 1  PERSON_RECON_ENABLED=1 on an authorized host (off by default).
 *   Lawful use: operator acknowledges the lawful-use notice and names a lawful basis.
 *   Stage 2  an ACTIVE, in-window engagement scope that EXPLICITLY lists the subject with a typed entry:
 *            username:<handle>  email:<addr>  geo:<lat>/<lon>/<radius_m>  media:*  (exact, case-insensitive —
 *            the generic ladder's prefix match is too loose for people).
 *   Stage 3  attestation "authorized under scope <id>", written to the hash-chained offsec audit log.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendAudit, enforceLadder, getScope, type EngagementScope } from "@/lib/offsec/scope-ladder"

export const LAWFUL_BASES = {
  "authorized-engagement": "Written authorization (SOW/ROE) for a security assessment that includes this subject",
  "subject-consent": "The subject has given informed consent to this research",
  "self-audit": "The operator is auditing their own exposure / accounts",
  "legal-process": "Lawful process (court order, subpoena) or counsel-directed investigation",
} as const
export type LawfulBasis = keyof typeof LAWFUL_BASES

export const LAWFUL_NOTICE =
  "I will only research subjects listed in an active engagement scope under the lawful basis I selected; I will use public data and official APIs only, " +
  "respect each platform's terms, not attempt to access private/locked content, not harass, stalk, dox or discriminate, and handle personal data under applicable law (GDPR/CCPA/etc.)."

export type ReconCapability = "username" | "exif" | "geo"

export interface GateInput {
  capability: ReconCapability
  scopeId?: string
  /** Typed subject: username:<u> | email:<e> | geo:<lat>/<lon> | media:<sha256> */
  subject: string
  attestation?: string
  acknowledged?: boolean
  lawfulBasis?: string
  operator?: string
}
export type GateResult = { ok: true; scope: EngagementScope; matched: string } | { ok: false; status: number; error: string; detail: string; stage: 0 | 1 | 2 | 3 }

export function reconEnabled(): boolean {
  const v = (process.env.PERSON_RECON_ENABLED || "").trim().toLowerCase()
  return v === "1" || v === "true" || v === "on"
}

function haversineM(a: [number, number], b: [number, number]): number {
  const R = 6371e3
  const r = (d: number) => (d * Math.PI) / 180
  const dLat = r(b[0] - a[0])
  const dLon = r(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Exact typed match; geo subjects must fall inside a geo:<lat>/<lon>/<radius_m> fence. */
export function matchSubject(scope: EngagementScope, subject: string): string | null {
  const s = subject.trim().toLowerCase()
  const [kind, ...rest] = s.split(":")
  const val = rest.join(":")
  for (const raw of scope.authorizedTargets) {
    const a = raw.trim().toLowerCase()
    if (kind === "geo" && a.startsWith("geo:")) {
      const [lat, lon, rad] = a.slice(4).split("/").map(Number)
      const [slat, slon] = val.split("/").map(Number)
      if ([lat, lon, slat, slon].every(Number.isFinite) && haversineM([lat, lon], [slat, slon]) <= (Number.isFinite(rad) ? rad : 250)) return a
      continue
    }
    if (kind === "media" && a === "media:*") return a
    if (a === s) return a
  }
  return null
}

type Deny = Extract<GateResult, { ok: false }>
function denier(g: GateInput) {
  return (stage: 0 | 1 | 2 | 3, status: number, error: string, detail: string): Deny => {
    appendAudit({ scopeId: g.scopeId ?? null, capability: `person-recon:${g.capability}`, target: g.subject.slice(0, 200), operator: g.operator, attestation: (g.attestation || "").slice(0, 300), allowed: false, reason: error })
    return { ok: false, status, error, detail, stage }
  }
}

/**
 * Subject-independent checks (stage 1, lawful-use ack, basis), audited on denial. Used on its own before a step that
 * must contact a third party to learn the subject (geocoding an address), and as the first half of gateRecon.
 */
export function preGate(g: GateInput): Deny | null {
  const deny = denier(g)
  if (!reconEnabled()) return deny(1, 423, "stage1_locked", "Person & Place Recon is off. Set PERSON_RECON_ENABLED=1 on an authorized host.")
  if (!g.acknowledged) return deny(0, 412, "lawful_use_ack_required", LAWFUL_NOTICE)
  if (!g.lawfulBasis || !(g.lawfulBasis in LAWFUL_BASES)) return deny(0, 412, "lawful_basis_required", `Choose one of: ${Object.keys(LAWFUL_BASES).join(", ")}`)
  return null
}

export function gateRecon(g: GateInput): GateResult {
  const cap = `person-recon:${g.capability}`
  const deny = denier(g)
  const pre = preGate(g)
  if (pre) return pre
  const scope = g.scopeId ? getScope(g.scopeId) : null
  if (!scope) return deny(2, 412, "stage2_no_scope", "Select an active engagement scope that lists this subject.")
  const matched = matchSubject(scope, g.subject)
  if (!matched) {
    return deny(2, 403, "stage2_subject_not_in_scope", `${g.subject} is not explicitly listed in scope "${scope.name}". Add a typed entry (username:<h>, email:<e>, geo:<lat>/<lon>/<radius_m>, media:*).`)
  }
  // Ladder enforces active + in-window + attestation, and writes the audit entry (exact match on the typed entry).
  const r = enforceLadder({
    capability: cap,
    scopeId: scope.id,
    target: matched,
    attestation: `${g.attestation || ""} | basis=${g.lawfulBasis} | ack=lawful-use`,
    stage1Enabled: true,
    operator: g.operator,
  })
  if (r.blocked) return { ok: false, status: 403, error: r.check.reason.split(":")[0], detail: r.check.reason, stage: r.check.stage }
  return { ok: true, scope, matched }
}
