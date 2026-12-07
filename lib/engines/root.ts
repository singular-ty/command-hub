/**
 * Shared singular-ty-engines root resolution for hub routes and runners.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 *
 * Prefer ENGINES_ROOT. HEIMDALL_ENGINES_ROOT is kept as a backward-compatible alias
 * (older handshake tests / .env files). Never invent a healthy engine when the
 * checkout or its .venv is missing — callers must report that honestly.
 */
import fs from "fs"
import path from "path"

/** Canonical in-container engines mount (docker-compose.override.yml: ~/singular-ty-engines -> /engines:ro). */
export const ENGINES_ROOT_DEFAULT = "/engines"
/** Old image path, kept only as a fallback alias when /engines is absent. */
export const ENGINES_ROOT_LEGACY = "/workspace/singular-ty-engines"

/** Resolve the engines checkout. Optional override wins (tests / callers); then env; then /engines (or the legacy alias if only it exists). */
export function resolveEnginesRoot(override?: string): string {
  const fromOverride = override?.trim()
  if (fromOverride) return fromOverride
  const fromEnv =
    process.env.ENGINES_ROOT?.trim() ||
    process.env.HEIMDALL_ENGINES_ROOT?.trim() ||
    ""
  if (fromEnv) return fromEnv
  try {
    if (!fs.existsSync(ENGINES_ROOT_DEFAULT) && fs.existsSync(ENGINES_ROOT_LEGACY)) return ENGINES_ROOT_LEGACY
  } catch {
    /* fall through to the canonical default */
  }
  return ENGINES_ROOT_DEFAULT
}

export type EnginesPython = {
  python: string
  /** Where the interpreter came from. */
  source: "venv" | "system" | "path"
  /** Expected venv interpreter path (may be missing). */
  venvPath: string
  venvPresent: boolean
}

/**
 * Prefer `<engines>/.venv/bin/python` (requirements-smoke.txt).
 * Falls back to system python3 — callers must still treat missing scripts
 * and failed smokes as not-healthy, never fake SMOKE_OK.
 */
export function resolveEnginesPython(root = resolveEnginesRoot()): EnginesPython {
  const venvPath = path.join(root, ".venv", "bin", "python")
  if (fs.existsSync(venvPath)) {
    return { python: venvPath, source: "venv", venvPath, venvPresent: true }
  }
  if (fs.existsSync("/usr/bin/python3")) {
    return { python: "/usr/bin/python3", source: "system", venvPath, venvPresent: false }
  }
  return { python: "python3", source: "path", venvPath, venvPresent: false }
}

export function enginesCheckoutPresent(root = resolveEnginesRoot()): boolean {
  try {
    return fs.existsSync(root) && fs.statSync(root).isDirectory()
  } catch {
    return false
  }
}

/** Exact command operators use to create the smoke venv (fail honestly if skipped). */
export const ENGINES_VENV_BOOTSTRAP = [
  "python3 -m venv .venv",
  " .venv/bin/pip install -U pip",
  " .venv/bin/pip install -r requirements-smoke.txt",
].join(" &&")
