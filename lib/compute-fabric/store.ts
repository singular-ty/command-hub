/**
 * On-disk store for route logs, jobs, and artifact records.
 * Path from COMPUTE_FABRIC_DATA_DIR, defaulting to local-data/compute-fabric
 * (gitignored). Never writes secrets.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { setEngineDataDir } from "./engine.mjs"

let overrideDir: string | null = null

export function setFabricDataDirForTests(dir: string | null): void {
  overrideDir = dir
  setEngineDataDir(dir)
}

export function fabricDataDir(env: Record<string, string | undefined> = process.env): string {
  if (overrideDir) return overrideDir
  const fromEnv = env.COMPUTE_FABRIC_DATA_DIR?.trim()
  if (fromEnv) return fromEnv
  return path.join(process.cwd(), "local-data", "compute-fabric")
}

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export function appendJsonl(filePath: string, record: unknown): void {
  ensureDir(path.dirname(filePath))
  appendFileSync(filePath, `${JSON.stringify(record)}\n`, "utf8")
}

export function readJsonl<T>(filePath: string): T[] {
  if (!existsSync(filePath)) return []
  const text = readFileSync(filePath, "utf8")
  const out: T[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      out.push(JSON.parse(trimmed) as T)
    } catch {
      // skip corrupt line rather than invent a record
    }
  }
  return out
}

export function writeJsonFile(filePath: string, value: unknown): void {
  ensureDir(path.dirname(filePath))
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

export function routeLogPath(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "route-log.jsonl")
}

export function jobLogPath(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "jobs.jsonl")
}

export function artifactIndexPath(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "artifacts.jsonl")
}

export function artifactDir(env?: Record<string, string | undefined>): string {
  return path.join(fabricDataDir(env), "artifacts")
}
