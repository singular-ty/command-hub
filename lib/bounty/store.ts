/**
 * Business bounty / licensed disclosure workflow.
 * Legal channel only — no exploit binary generation.
 * osec5: optional engagement link — targets must sit inside the engagement's scope
 * (fail-closed, lib/bounty/scope.ts) — plus report export (lib/bounty/export.ts).
 */

import fs from "fs"
import path from "path"
import { randomUUID, createHash } from "crypto"
import { listEngagements, type Engagement } from "@/lib/offsec/engagements-store"
import { partitionTargets } from "./scope"

export type BountyStatus = "draft" | "review" | "submitted"

export const BOUNTY_PLATFORMS = ["hackerone", "bugcrowd", "intigriti", "yeswehack", "vdp", "private", "other"] as const
export type BountyPlatform = (typeof BOUNTY_PLATFORMS)[number]

export type BountySubmission = {
  id: string
  title: string
  summary: string
  severity?: string
  status: BountyStatus
  fromHub?: string
  intelId?: string
  createdAt: string
  updatedAt: string
  summaryHash: string
  lattice_sync: false
  hold: "HOLD_VYRNA_UNSYNC"
  /** osec5 (optional, add-only): link to an engagement whose scope governs the targets. */
  engagementId?: string
  program?: string
  platform?: BountyPlatform
  targets?: string[]
  /** True only when linked to an engagement AND every target is inside its scope. */
  scopeVerified?: boolean
}

const DIR = path.join(process.cwd(), "data", "bounty")
const FILE = path.join(DIR, "submissions.json")

const FORBIDDEN = /(exploit\s*poc|weaponiz|shellcode|ransomware\s*builder)/i

function ensure(): void {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
}

function readAll(): BountySubmission[] {
  try {
    if (!fs.existsSync(FILE)) return []
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8"))
    return (Array.isArray(raw) ? raw : []).map((s: BountySubmission) => ({
      ...s,
      lattice_sync: false as const,
      hold: "HOLD_VYRNA_UNSYNC" as const,
    }))
  } catch {
    return []
  }
}

function writeAll(list: BountySubmission[]): void {
  ensure()
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 })
}

export function listBounties(): BountySubmission[] {
  return readAll().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getBounty(id: string): BountySubmission | null {
  return readAll().find((s) => s.id === id) || null
}

export function getEngagementForBounty(sub: BountySubmission): Engagement | null {
  if (!sub.engagementId) return null
  return listEngagements().find((e) => e.id === sub.engagementId) || null
}

export function createBounty(input: {
  title: string
  summary: string
  severity?: string
  fromHub?: string
  intelId?: string
  engagementId?: string
  program?: string
  platform?: string
  targets?: string[]
}): { ok: true; submission: BountySubmission } | { ok: false; error: string; outOfScope?: string[] } {
  const title = (input.title || "").trim().slice(0, 200)
  const summary = (input.summary || "").trim().slice(0, 8000)
  if (!title || !summary) return { ok: false, error: "title and summary required" }
  if (FORBIDDEN.test(title + " " + summary)) {
    return { ok: false, error: "Rejected: weaponized exploit content not allowed in bounty lane" }
  }
  const targets = (input.targets || [])
    .map((t) => String(t).trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 100)
  const engagementId = (input.engagementId || "").trim() || undefined
  let engagement: Engagement | null = null
  if (engagementId) {
    engagement = listEngagements().find((e) => e.id === engagementId) || null
    if (!engagement) return { ok: false, error: "engagement not found" }
    if (engagement.status === "closed") return { ok: false, error: `engagement "${engagement.name}" is closed` }
    const { outOfScope } = partitionTargets(engagement.scope, targets)
    if (outOfScope.length) {
      return { ok: false, error: `Out of scope for engagement "${engagement.name}": ${outOfScope.join(", ")}`, outOfScope }
    }
  }
  const platform = (BOUNTY_PLATFORMS as readonly string[]).includes(String(input.platform || ""))
    ? (input.platform as BountyPlatform)
    : undefined
  const now = new Date().toISOString()
  const submission: BountySubmission = {
    id: randomUUID(),
    title,
    summary,
    severity: input.severity,
    status: "draft",
    fromHub: input.fromHub,
    intelId: input.intelId,
    createdAt: now,
    updatedAt: now,
    summaryHash: createHash("sha256").update(summary).digest("hex").slice(0, 16),
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    engagementId,
    program: (input.program || "").trim().slice(0, 160) || undefined,
    platform,
    targets: targets.length ? targets : undefined,
    scopeVerified: Boolean(engagement) && targets.length > 0,
  }
  const all = readAll()
  all.push(submission)
  writeAll(all)
  return { ok: true, submission }
}

export function updateBountyStatus(
  id: string,
  status: BountyStatus,
): { ok: true; submission: BountySubmission } | { ok: false; error: string } {
  if (!["draft", "review", "submitted"].includes(status)) {
    return { ok: false, error: "invalid status" }
  }
  const all = readAll()
  const idx = all.findIndex((s) => s.id === id)
  if (idx < 0) return { ok: false, error: "not found" }
  all[idx] = {
    ...all[idx],
    status,
    updatedAt: new Date().toISOString(),
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
  }
  writeAll(all)
  return { ok: true, submission: all[idx] }
}
