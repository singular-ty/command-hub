/**
 * Bug-bounty report export (osec5): Markdown + JSON from REAL stored data only.
 * Sections without data are omitted or carry an explicit "not recorded" note; nothing is
 * invented. Related findings come from the linked engagement (engagements DB).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import type { Engagement, Finding, FindingSeverity } from "@/lib/offsec/engagements-store"
import type { BountySubmission } from "./store"
import { inScope, normalizeAsset } from "./scope"

const SEV_WEIGHT: Record<FindingSeverity, number> = { critical: 5, high: 4, medium: 3, low: 2, info: 1 }

/** Engagement findings whose target is one of the submission's targets. */
export function relatedFindings(sub: BountySubmission, engagement: Engagement | null): Finding[] {
  if (!engagement || !sub.targets?.length) return []
  const wanted = new Set(sub.targets.map(normalizeAsset).filter(Boolean))
  return engagement.findings
    .filter((f) => f.target && wanted.has(normalizeAsset(f.target)))
    .sort((a, b) => (SEV_WEIGHT[b.severity] || 0) - (SEV_WEIGHT[a.severity] || 0))
}

export interface BountyExport {
  submission: BountySubmission
  engagement: { id: string; name: string; client?: string; status: string; scope: string[] } | null
  targets: { asset: string; inScope: boolean | null }[]
  relatedFindings: Finding[]
  generatedAt: string
  lattice_sync: false
}

export function buildBountyExport(sub: BountySubmission, engagement: Engagement | null, now = new Date()): BountyExport {
  return {
    submission: sub,
    engagement: engagement
      ? { id: engagement.id, name: engagement.name, client: engagement.client, status: engagement.status, scope: engagement.scope }
      : null,
    targets: (sub.targets || []).map((asset) => ({ asset, inScope: engagement ? inScope(engagement.scope, asset) : null })),
    relatedFindings: relatedFindings(sub, engagement),
    generatedAt: now.toISOString(),
    lattice_sync: false,
  }
}

function cell(v: string | undefined | null): string {
  return String(v ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ") || "—"
}

export function renderBountyMarkdown(x: BountyExport): string {
  const s = x.submission
  const L: string[] = []
  L.push(`# ${s.title}`)
  L.push("")
  L.push(`> Bug bounty report · ${s.status} · generated ${x.generatedAt} · Singular/ty Command Hub`)
  L.push("")
  L.push("| Field | Value |")
  L.push("| --- | --- |")
  L.push(`| Program | ${cell(s.program)} |`)
  L.push(`| Platform | ${cell(s.platform)} |`)
  L.push(`| Severity | ${cell(s.severity)} |`)
  L.push(`| Engagement | ${x.engagement ? cell(`${x.engagement.name}${x.engagement.client ? ` (${x.engagement.client})` : ""}`) : "not linked"} |`)
  L.push(`| Scope verified | ${s.scopeVerified ? "yes — every asset is inside the engagement scope" : "NO — not linked to an engagement or no assets listed"} |`)
  L.push(`| Summary sha256/16 | ${cell(s.summaryHash)} |`)
  L.push("")
  L.push("## Assets")
  L.push("")
  if (x.targets.length) {
    for (const t of x.targets) {
      const tag = t.inScope === null ? "scope unverified" : t.inScope ? "in scope" : "OUT OF SCOPE"
      L.push(`- \`${t.asset}\` — ${tag}`)
    }
  } else {
    L.push("_No assets recorded._")
  }
  L.push("")
  L.push("## Summary")
  L.push("")
  L.push(s.summary)
  L.push("")
  L.push("## Steps to reproduce")
  L.push("")
  L.push("_Not recorded in the hub — add reproduction steps before submitting._")
  L.push("")
  if (x.relatedFindings.length) {
    L.push("## Related engagement findings")
    L.push("")
    for (const f of x.relatedFindings) {
      L.push(`### ${f.title} _(${f.severity})_`)
      L.push("")
      if (f.target) L.push(`**Target:** ${f.target}  `)
      L.push(`**Description:** ${f.description || "—"}`)
      if (f.evidence) L.push(`\n**Evidence:** ${f.evidence}`)
      if (f.recommendation) L.push(`\n**Recommendation:** ${f.recommendation}`)
      L.push("")
    }
  }
  L.push("---")
  L.push("")
  L.push(
    "Prepared for coordinated disclosure through the program's official channel. The bounty lane rejects weaponized exploit content.",
  )
  L.push("Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.")
  return L.join("\n")
}

export function exportFilename(sub: BountySubmission, ext: "md" | "json"): string {
  const slug = sub.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "report"
  return `bounty-${slug}-${sub.id.slice(0, 8)}.${ext}`
}
