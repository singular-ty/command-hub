/**
 * Phone-suite local store: one chmod 600 JSON file per concern under PHONE_SUITE_DATA_DIR
 * (default ./local-data/phone-suite). Atomic writes. No secrets are ever written here.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export type Env = Record<string, string | undefined>
export interface SuiteHooks {
  env?: Env
  now?: () => number
  cwd?: string
  fetchImpl?: typeof fetch
}

export const envOf = (h?: SuiteHooks): Env => h?.env ?? process.env
export const nowOf = (h?: SuiteHooks) => (h?.now ? h.now() : Date.now())

export function dataDir(h?: SuiteHooks): string {
  return envOf(h).PHONE_SUITE_DATA_DIR?.trim() || path.join(h?.cwd ?? process.cwd(), "local-data", "phone-suite")
}

export function readJson<T>(name: string, fallback: T, h?: SuiteHooks): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir(h), name), "utf8")) as T
  } catch {
    return fallback
  }
}

export function writeJson(name: string, value: unknown, h?: SuiteHooks): void {
  const dir = dataDir(h)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const p = path.join(dir, name)
  const tmp = `${p}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, p)
}
