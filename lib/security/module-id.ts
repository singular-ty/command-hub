/**
 * Module id validation + path containment (N2 / F9 residual, Heimdall deep map 2026-11-27).
 * A module id is an allow-listed slug; it is then resolved and checked to sit strictly
 * inside the modules root. Both checks must pass. Fail closed.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import path from "path"

/** lowercase slug: starts with [a-z0-9], then [a-z0-9-], 2..48 chars total, no trailing dash */
export const MODULE_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])$/

/** ids that collide with bay internals */
const RESERVED = new Set(["proposals", "registry", "node-modules", "con", "nul", "aux", "prn"])

export type ModuleIdCheck = { ok: true; id: string } | { ok: false; error: string }

export function validateModuleId(raw: unknown): ModuleIdCheck {
  if (typeof raw !== "string") return { ok: false, error: "module_id_not_string" }
  if (raw !== raw.trim()) return { ok: false, error: "module_id_whitespace" }
  if (!MODULE_ID_RE.test(raw)) return { ok: false, error: "module_id_invalid_slug" }
  if (raw.includes("--")) return { ok: false, error: "module_id_invalid_slug" }
  if (RESERVED.has(raw)) return { ok: false, error: "module_id_reserved" }
  return { ok: true, id: raw }
}

/**
 * Resolve `child` under `root` and return the absolute path, or null when the result
 * is the root itself or escapes it (../, absolute paths, separators).
 */
export function resolveContained(root: string, child: string): string | null {
  const base = path.resolve(root)
  const target = path.resolve(base, child)
  const rel = path.relative(base, target)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null
  if (rel.includes(path.sep)) return null // exactly one level below root
  return target
}
