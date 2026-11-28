/**
 * Investigator scope gate — follows the hub's staged ladder (lib/offsec/scope-ladder):
 *   organization   → allowed with a public-source note (official/public records only).
 *   public-figure  → allowed with a public-source note + the public ROLE examined.
 *   person         → Stage 1 locked unless INVESTIGATOR_PERSON_CASES=1 on this host, then a
 *                    lawful basis (self-audit | written-consent), an explicit consent checkbox and a
 *                    note; written consent also needs a consent reference (signed doc / ticket id).
 * Every attempt (allowed or denied) is appended to the tamper-evident scope audit chain.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendAudit } from "@/lib/offsec/scope-ladder"
import { PERSON_BASES, isSubjectKind, type PersonBasis, type ScopeRecord, type SubjectKind } from "./model"

export const INVESTIGATOR_CAPABILITY = "investigator:create-case"

export interface CaseGateInput {
  subjectKind: unknown
  subject: string
  operator?: string
  publicSourceNote?: string
  publicRole?: string
  basis?: string
  consentAttested?: boolean
  consentNote?: string
  consentRef?: string
}

export type CaseGateResult =
  | { ok: true; scope: ScopeRecord }
  | { ok: false; status: number; error: string; detail: string; stage: number }

export function personCasesEnabled(): boolean {
  const v = process.env.INVESTIGATOR_PERSON_CASES
  return v === "1" || v === "true"
}

export function gateCase(g: CaseGateInput, now = new Date().toISOString()): CaseGateResult {
  const operator = (g.operator || "operator").trim().slice(0, 120) || "operator"
  const subject = (g.subject || "").trim()
  const kind = g.subjectKind
  const audit = (allowed: boolean, reason: string, attestation: string) =>
    appendAudit({ scopeId: null, capability: INVESTIGATOR_CAPABILITY, target: `${String(kind)}:${subject.slice(0, 160)}`, operator, attestation, allowed, reason })
  const deny = (stage: number, status: number, error: string, detail: string): CaseGateResult => {
    audit(false, error, `${String(kind)} | ${detail}`.slice(0, 380))
    return { ok: false, status, error, detail, stage }
  }

  if (!subject) return deny(0, 400, "subject_required", "Name the case subject.")
  if (!isSubjectKind(kind)) return deny(0, 400, "subject_kind_required", "subjectKind must be organization | public-figure | person.")
  const sk: SubjectKind = kind
  const note = (g.publicSourceNote || "").trim()

  if (sk === "organization" || sk === "public-figure") {
    if (note.length < 10) return deny(3, 412, "public_source_note_required", "Describe the public/official sources this case relies on (≥10 chars).")
    const role = (g.publicRole || "").trim()
    if (sk === "public-figure" && role.length < 3) return deny(3, 412, "public_role_required", "State the public role being examined (e.g. 'CEO of X').")
    const a = audit(true, "ok", `public-sources: ${note}${role ? ` | role: ${role}` : ""}`.slice(0, 380))
    return { ok: true, scope: { subjectKind: sk, publicSourceNote: note.slice(0, 600), publicRole: role ? role.slice(0, 200) : undefined, operator, attestedAt: now, auditHash: a.hash } }
  }

  // person — staged ladder
  if (!personCasesEnabled()) {
    return deny(1, 423, "stage1_person_cases_locked", "Cases about private persons are off. Enable INVESTIGATOR_PERSON_CASES=1 on an authorized host, then attest self-audit or written consent.")
  }
  const basis = (g.basis || "") as PersonBasis
  if (!(PERSON_BASES as readonly string[]).includes(basis)) return deny(2, 412, "basis_required", `Choose a basis: ${PERSON_BASES.join(" | ")}.`)
  if (g.consentAttested !== true) return deny(3, 412, "consent_attestation_required", "Tick the consent attestation.")
  const cNote = (g.consentNote || "").trim()
  if (cNote.length < 20) return deny(3, 412, "consent_note_required", "Explain the consent / self-audit context (≥20 chars).")
  const ref = (g.consentRef || "").trim()
  if (basis === "written-consent" && ref.length < 3) return deny(3, 412, "consent_ref_required", "Reference the written consent (signed doc id, ticket, date).")
  const a = audit(true, "ok", `person | basis=${basis} | consent=attested | ref=${ref || "-"} | ${cNote}`.slice(0, 380))
  return {
    ok: true,
    scope: { subjectKind: "person", basis, consentAttested: true, consentNote: cNote.slice(0, 600), consentRef: ref ? ref.slice(0, 200) : undefined, operator, attestedAt: now, auditHash: a.hash },
  }
}
