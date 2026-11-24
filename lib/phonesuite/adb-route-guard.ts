/**
 * Shared server-side guard for the Phone Suite /api/adb/* routes (own-device ADB control).
 *
 *  - Auth: requireHubAuth with requireInSecureMode (same as every existing /api/adb route).
 *  - Validation: re-uses the Android Lab validators (no shell metacharacters, no traversal).
 *  - Audit: every attempted device action is appended to the hash-chained staged-ladder audit
 *    log (local-data/scope-audit/audit.jsonl) that feeds the Heimdall audit timeline, and
 *    rejected input raises a Heimdall IDS event.
 *  - Honest degradation: missing adb / missing device map to explicit status codes, never a
 *    fabricated success.
 */

import fs from "fs"
import path from "path"
import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { recordIdsThreat } from "@/lib/security/ids-status"
import { appendAudit } from "@/lib/offsec/scope-ladder"
import {
  LabInputError,
  assertDevicePath,
  assertForwardSpec,
  assertSerial,
  clampInt,
} from "@/lib/offsec/android-lab/validate"

export { LabInputError, assertDevicePath, assertForwardSpec, assertSerial, clampInt }

export type AdbSurface = "install" | "push" | "pull" | "files" | "forward" | "logcat"

export function guardAdb(req: Request, surface: AdbSurface): NextResponse | null {
  return requireHubAuth(req, { surface: `adb:${surface}`, requireInSecureMode: true })
}

export function auditAdb(entry: { surface: AdbSurface; action: string; target?: string; allowed: boolean; reason?: string }): void {
  try {
    appendAudit({
      scopeId: null,
      capability: `phone-suite:adb:${entry.surface}:${entry.action}`,
      target: entry.target,
      operator: "hub-operator",
      attestation: "own-device ADB control via Phone Suite",
      allowed: entry.allowed,
      reason: entry.reason,
    })
  } catch {
    /* audit is best-effort on read-only hosts; never block the response on it */
  }
}

const LOG_TAG_RE = /^[A-Za-z0-9_.-]{1,64}$/
const PRIORITIES = ["V", "D", "I", "W", "E", "F"] as const
export type LogPriority = (typeof PRIORITIES)[number]

/** Builds logcat filter specs from a validated tag + priority. Returns [] for "everything". */
export function buildLogcatFilter(tag: unknown, priority: unknown): string[] {
  const p = typeof priority === "string" && priority ? priority.toUpperCase() : ""
  if (p && !(PRIORITIES as readonly string[]).includes(p)) throw new LabInputError("invalid logcat priority (V/D/I/W/E/F)")
  const t = typeof tag === "string" ? tag.trim() : ""
  if (t && !LOG_TAG_RE.test(t)) throw new LabInputError("invalid logcat tag (letters, digits, _ . - only)")
  if (t) return [`${t}:${p || "V"}`, "*:S"]
  if (p) return [`*:${p}`]
  return []
}

/** Workspace for uploaded APKs / push sources / pulled files (gitignored under data/). */
export function phoneSuiteWorkspace(): { root: string; apks: string; push: string; pull: string } {
  const override = process.env.PHONE_SUITE_WORKSPACE?.trim()
  const root =
    override && path.isAbsolute(override) && !override.includes("\0")
      ? path.resolve(override)
      : path.join(process.cwd(), "data", "phone-suite")
  const ws = { root, apks: path.join(root, "apks"), push: path.join(root, "push"), pull: path.join(root, "pull") }
  for (const d of Object.values(ws)) fs.mkdirSync(d, { recursive: true, mode: 0o700 })
  return ws
}

/** Reduce a client-supplied file name to a safe basename (no separators, no dotfiles). */
export function safeUploadName(name: unknown, requiredExt?: string): string {
  if (typeof name !== "string" || !name) throw new LabInputError("file name required")
  const base = name.split(/[\\/]/).pop() || ""
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "").slice(0, 120)
  if (!cleaned || cleaned === "." || cleaned === "..") throw new LabInputError("invalid file name")
  if (requiredExt && !cleaned.toLowerCase().endsWith(requiredExt)) {
    throw new LabInputError(`file must end in ${requiredExt}`)
  }
  return cleaned
}

export const MAX_APK_BYTES = 300 * 1024 * 1024
export const MAX_PUSH_BYTES = 200 * 1024 * 1024
export const MAX_PULL_BYTES = 100 * 1024 * 1024

/** Map adb/validation failures to honest HTTP responses. */
export function adbErrorResponse(surface: AdbSurface, error: unknown, target?: string): NextResponse {
  const message = error instanceof Error ? error.message : String(error)
  if (error instanceof LabInputError) {
    recordIdsThreat({ severity: "medium", source: `adb-${surface}`, message: `Rejected ${surface} input: ${message}`, blocked: true })
    auditAdb({ surface, action: "rejected", target, allowed: false, reason: message })
    return NextResponse.json({ ok: false, error: "invalid_input", detail: message }, { status: 400 })
  }
  if (/Failed to execute ADB|ENOENT/.test(message)) {
    return NextResponse.json(
      {
        ok: false,
        error: "adb_not_installed",
        detail: "adb is not installed on the hub host. Install Android platform-tools, enable USB debugging, then reconnect.",
      },
      { status: 503 },
    )
  }
  if (/not found|not ready|no devices|device offline|unauthorized/i.test(message)) {
    return NextResponse.json(
      { ok: false, error: "device_unavailable", detail: message.slice(0, 300) },
      { status: 404 },
    )
  }
  return NextResponse.json({ ok: false, error: `${surface}_failed`, detail: message.slice(0, 500) }, { status: 500 })
}
