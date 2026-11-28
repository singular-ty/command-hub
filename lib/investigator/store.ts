/**
 * Investigator case store (server only): local-data/investigator/cases/<id>.json (gitignored),
 * atomic writes, 0600. Starts EMPTY — no case is seeded.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import type { InvestigatorCase } from "./model"

let dirOverride: string | null = null
export function setInvestigatorDirForTests(dir: string | null): void {
  dirOverride = dir
}
export function investigatorDir(): string {
  return dirOverride || process.env.INVESTIGATOR_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "investigator")
}
function casesDir(): string {
  return path.join(investigatorDir(), "cases")
}
const ID_RE = /^[a-z0-9-]{8,64}$/
function caseFile(id: string): string | null {
  return ID_RE.test(id) ? path.join(casesDir(), `${id}.json`) : null
}

export const MAX_ENTITIES = 5_000
export const MAX_CASES = 500

export function listCases(): InvestigatorCase[] {
  try {
    const d = casesDir()
    if (!fs.existsSync(d)) return []
    return fs
      .readdirSync(d)
      .filter((f) => f.endsWith(".json"))
      .slice(0, MAX_CASES)
      .map((f) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) as InvestigatorCase
        } catch {
          return null
        }
      })
      .filter((c): c is InvestigatorCase => !!c && c.version === 1 && Array.isArray(c.entities))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  } catch {
    return []
  }
}

export function loadCase(id: string): InvestigatorCase | null {
  const f = caseFile(id)
  if (!f || !fs.existsSync(f)) return null
  try {
    const c = JSON.parse(fs.readFileSync(f, "utf8")) as InvestigatorCase
    return c && c.version === 1 ? c : null
  } catch {
    return null
  }
}

export function saveCase(c: InvestigatorCase): void {
  const f = caseFile(c.id)
  if (!f) throw new Error("invalid_case_id")
  if (c.entities.length > MAX_ENTITIES) throw new Error(`case_too_large: ${c.entities.length} > ${MAX_ENTITIES}`)
  fs.mkdirSync(casesDir(), { recursive: true, mode: 0o700 })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(c, null, 1), { mode: 0o600 })
  fs.renameSync(tmp, f)
}

export function deleteCase(id: string): boolean {
  const f = caseFile(id)
  if (!f || !fs.existsSync(f)) return false
  fs.rmSync(f)
  return true
}
