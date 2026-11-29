/**
 * EchoNexus local state dir: <ECHONEXUS_DATA_DIR or local-data/echonexus>. Files are mode 600.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export function echonexusDataDir(env: Record<string, string | undefined> = process.env): string {
  return path.resolve(env.ECHONEXUS_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "echonexus"))
}

export function dataPath(name: string, env?: Record<string, string | undefined>): string {
  const dir = echonexusDataDir(env)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return path.join(dir, name)
}

export function readJson<T>(name: string, fallback: T, env?: Record<string, string | undefined>): T {
  try {
    return JSON.parse(fs.readFileSync(dataPath(name, env), "utf8")) as T
  } catch {
    return fallback
  }
}

export function writeJson(name: string, value: unknown, env?: Record<string, string | undefined>): void {
  const p = dataPath(name, env)
  const tmp = `${p}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 })
  fs.renameSync(tmp, p)
}
