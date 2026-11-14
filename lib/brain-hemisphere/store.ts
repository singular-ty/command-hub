/**
 * Pool persistence — JSON file under BRAIN_DATA_DIR (default <cwd>/data/brain, git-ignored via /data/*).
 * Atomic write (tmp + rename). Same schema as the Kotlin engine (BRAIN_POOL_FILE).
 */
import fs from "node:fs"
import path from "node:path"
import type { SymbolGlyph } from "./types"

export const POOL_SCHEMA = "brain-hemisphere/pool@1"

export type PoolFile = {
  schema: typeof POOL_SCHEMA
  savedAt: string
  engine: string
  symbols: SymbolGlyph[]
  metrics?: Record<string, number>
  hold: "HOLD_VYRNA_UNSYNC"
  lattice_sync: false
}

export function defaultPoolPath(): string {
  if (process.env.BRAIN_POOL_FILE?.trim()) return process.env.BRAIN_POOL_FILE.trim()
  const dir = process.env.BRAIN_DATA_DIR?.trim() || path.join(process.cwd(), "data", "brain")
  return path.join(dir, "pool.json")
}

export function readPoolFile(p: string): PoolFile | null {
  try {
    if (!fs.existsSync(p)) return null
    const j = JSON.parse(fs.readFileSync(p, "utf8")) as PoolFile
    if (j?.schema !== POOL_SCHEMA || !Array.isArray(j.symbols)) return null
    return j
  } catch {
    return null
  }
}

export function writePoolFile(p: string, data: Omit<PoolFile, "schema" | "savedAt" | "hold" | "lattice_sync">): void {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  const body: PoolFile = { schema: POOL_SCHEMA, savedAt: new Date().toISOString(), hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false, ...data }
  fs.writeFileSync(tmp, JSON.stringify(body) + "\n", { mode: 0o600 })
  fs.renameSync(tmp, p)
}
