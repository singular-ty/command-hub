/**
 * Manual Cursor weekly-quota guard for paid mesh schedules.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { isPaidCloudTier, readCloudQuota } from "@/lib/cloud-quota"

describe("cloud quota flag", () => {
  it("does not skip when the manual flag is unset", () => {
    expect(readCloudQuota({}).exhausted).toBe(false)
    expect(readCloudQuota({ CURSOR_WEEKLY_QUOTA: "12" }).exhausted).toBe(false)
    expect(readCloudQuota({ CLOUD_QUOTA_EXHAUSTED: "0" }).exhausted).toBe(false)
    expect(readCloudQuota({ CURSOR_WEEKLY_QUOTA: "nope" }).exhausted).toBe(false)
  })

  it("treats CLOUD_QUOTA_EXHAUSTED and a zero quota as exhausted", () => {
    for (const source of [
      { CLOUD_QUOTA_EXHAUSTED: "1" },
      { CLOUD_QUOTA_EXHAUSTED: "true" },
      { CLOUD_QUOTA_EXHAUSTED: "yes" },
      { CURSOR_WEEKLY_QUOTA: "0" },
      { CURSOR_WEEKLY_QUOTA: "0.0" },
    ]) {
      const q = readCloudQuota(source)
      expect(q.exhausted, JSON.stringify(source)).toBe(true)
      expect(q.reason).toMatch(/manual flag/i)
      expect(q.reason).toMatch(/no Cursor API/i)
    }
  })

  it("counts only paid cloud tiers", () => {
    expect(isPaidCloudTier("payg")).toBe(true)
    expect(isPaidCloudTier("credits")).toBe(true)
    expect(isPaidCloudTier("spot")).toBe(true)
    expect(isPaidCloudTier("free-ish")).toBe(false)
  })
})

describe("mesh scheduleJob quota guard", () => {
  const dirs: string[] = []
  const prev = process.env.S3V3N_MESH_DIR

  afterEach(() => {
    vi.resetModules()
    if (prev === undefined) delete process.env.S3V3N_MESH_DIR
    else process.env.S3V3N_MESH_DIR = prev
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })

  async function load() {
    const dir = mkdtempSync(path.join(tmpdir(), "mesh-quota-"))
    dirs.push(dir)
    process.env.S3V3N_MESH_DIR = dir
    vi.resetModules()
    const mod = await import("@/lib/mesh/scheduler")
    return { ...mod, dir }
  }

  it("skips a paid seat when the quota flag is exhausted and does not lock it", async () => {
    const { scheduleJob, listLocks } = await load()
    const result = scheduleJob({
      providerId: "runpod",
      role: "train",
      title: "heavy cloud run",
      quotaEnv: { CLOUD_QUOTA_EXHAUSTED: "1" },
    })
    expect(result.ok).toBe(true)
    expect(result.skipped).toBe(true)
    expect(result.job?.status).toBe("skipped-quota")
    expect(result.job?.comboLocked).toBe(false)
    expect(listLocks().locks.runpod).toBeUndefined()
    expect(listLocks().jobs.some((j) => j.status === "queued")).toBe(false)
  })

  it("skips when CURSOR_WEEKLY_QUOTA is 0", async () => {
    const { scheduleJob } = await load()
    const result = scheduleJob({
      providerId: "modal",
      role: "reason",
      quotaEnv: { CURSOR_WEEKLY_QUOTA: "0" },
    })
    expect(result.skipped).toBe(true)
    expect(result.job?.providerId).toBe("modal")
  })

  it("still schedules a free-ish seat when the paid-cloud quota is exhausted", async () => {
    const { scheduleJob, listLocks } = await load()
    const result = scheduleJob({
      providerId: "kaggle",
      role: "train",
      quotaEnv: { CLOUD_QUOTA_EXHAUSTED: "1" },
    })
    expect(result.skipped).toBeFalsy()
    expect(result.ok).toBe(true)
    expect(result.job?.status).not.toBe("skipped-quota")
    expect(listLocks().locks.kaggle?.jobId).toBe(result.job?.id)
  })

  it("schedules a paid seat when the quota flag is unset", async () => {
    const { scheduleJob } = await load()
    const result = scheduleJob({
      providerId: "vastai",
      role: "train",
      quotaEnv: {},
    })
    expect(result.skipped).toBeFalsy()
    expect(result.ok).toBe(true)
    expect(result.job?.status === "queued" || result.job?.status === "noop-awaiting-creds").toBe(true)
  })
})
