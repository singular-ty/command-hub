/**
 * Manual guard for paid cloud schedules.
 * Command Hub has no Cursor API client and cannot read the weekly cloud-agent quota.
 * Operators set CLOUD_QUOTA_EXHAUSTED=1 or CURSOR_WEEKLY_QUOTA=0 when that quota is gone.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

const PAID = new Set(["credits", "payg", "spot"])

export function isPaidCloudTier(tier: string): boolean {
  return PAID.has(tier)
}

export type CloudQuota = {
  exhausted: boolean
  reason: string
}

const MANUAL = "This is a manual flag: Command Hub has no Cursor API to read the weekly quota."

function flagValue(source: Record<string, string | undefined> | undefined, key: "CLOUD_QUOTA_EXHAUSTED" | "CURSOR_WEEKLY_QUOTA"): string {
  if (source) return source[key]?.trim() ?? ""
  if (key === "CLOUD_QUOTA_EXHAUSTED") return process.env.CLOUD_QUOTA_EXHAUSTED?.trim() ?? ""
  return process.env.CURSOR_WEEKLY_QUOTA?.trim() ?? ""
}

export function readCloudQuota(source?: Record<string, string | undefined>): CloudQuota {
  const flag = flagValue(source, "CLOUD_QUOTA_EXHAUSTED").toLowerCase()
  if (flag === "1" || flag === "true" || flag === "yes") {
    return {
      exhausted: true,
      reason: `CLOUD_QUOTA_EXHAUSTED is set. Paid cloud schedules are skipped. ${MANUAL}`,
    }
  }
  const raw = flagValue(source, "CURSOR_WEEKLY_QUOTA")
  if (raw !== "") {
    const n = Number(raw)
    if (Number.isFinite(n) && n <= 0) {
      return {
        exhausted: true,
        reason: `CURSOR_WEEKLY_QUOTA is ${n}. Paid cloud schedules are skipped. ${MANUAL}`,
      }
    }
  }
  return {
    exhausted: false,
    reason: `Cloud quota flag is unset. Paid schedules are not blocked by the Cursor quota guard. ${MANUAL}`,
  }
}
