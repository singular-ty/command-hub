/**
 * AURORA BLACK: configurable data roots (no hardcoded box paths).
 *
 * Canonical in-container roots (docker-compose.override.yml mounts ~/singular-ty-data at /g18/*:ro and
 * the engines checkout at /engines:ro). The old image used /workspace/*; those mounts are kept as
 * aliases, so a root falls back to /workspace/<name> only when the /g18 path is absent and the alias exists.
 *
 *   G18_DATA_ROOT          default /g18
 *   TRANSLILUCENSE_ROOT    default <G18_DATA_ROOT>/translilucense
 *   VENICE_VAULT_ROOT      default <G18_DATA_ROOT>/venice-vault
 *   VERCEL_V0_ROOT         default <G18_DATA_ROOT>/vercel-v0
 *   ENGINES_ROOT           default /engines (see lib/engines/root.ts)
 */
import fs from "fs"
import path from "path"
import { resolveEnginesRoot } from "@/lib/engines/root"

export type G18DataName = "translilucense" | "venice-vault" | "vercel-v0"

const ENV_KEY: Record<G18DataName, string> = {
  translilucense: "TRANSLILUCENSE_ROOT",
  "venice-vault": "VENICE_VAULT_ROOT",
  "vercel-v0": "VERCEL_V0_ROOT",
}

export const G18_DATA_ROOT_DEFAULT = "/g18"
export const LEGACY_WORKSPACE_ROOT = "/workspace"

function exists(p: string): boolean {
  try {
    return fs.existsSync(p)
  } catch {
    return false
  }
}

/** Root directory for one of the G18 data sets. Env override wins; then /g18/<name>; then the /workspace alias if only it exists. */
export function g18Root(name: G18DataName, env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env[ENV_KEY[name]]?.trim()
  if (explicit) return explicit
  const base = env.G18_DATA_ROOT?.trim() || G18_DATA_ROOT_DEFAULT
  const canonical = path.posix.join(base, name)
  const legacy = path.posix.join(LEGACY_WORKSPACE_ROOT, name)
  if (!exists(canonical) && exists(legacy)) return legacy
  return canonical
}

/** Path inside a G18 data set, e.g. g18Path("venice-vault", "packs/FULL_RECALL_2026-09-24"). */
export function g18Path(name: G18DataName, ...parts: string[]): string {
  return path.posix.join(g18Root(name), ...parts)
}

/** Path inside the engines checkout (ENGINES_ROOT, default /engines). */
export function enginesPath(...parts: string[]): string {
  return path.posix.join(resolveEnginesRoot(), ...parts)
}
