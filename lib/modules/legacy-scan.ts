/**
 * Legacy module scan — real inventory of components/CommandHub/legacy/*.
 * Replaces the hardcoded mockLegacyModules list (invented versions, sizes, dates).
 *
 * Every field comes from the file itself: size and mtime from stat, dependencies from
 * import specifiers, description from the first doc comment, and "mounted" means an
 * app/ route actually imports the module. Version/author/compatibility are not
 * recorded in these files, so they are reported as such instead of invented.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
import fs from "node:fs"
import path from "node:path"

export interface LegacyModuleInfo {
  id: string
  name: string
  version: string
  description: string
  path: string
  status: "available" | "mounted" | "loading" | "error"
  dependencies: string[]
  lastModified: string
  size: string
  sizeBytes: number
  type: "component" | "service" | "integration" | "tool"
  author: string
  compatibility: string[]
  routes: string[]
}

export const LEGACY_DIR = path.join("components", "CommandHub", "legacy")
export const NOT_RECORDED = "not recorded in source"

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—"
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function importSpecifiers(src: string): string[] {
  const out = new Set<string>()
  const re = /(?:^|\n)\s*import\s+(?:type\s+)?(?:[^"'\n]*?\s+from\s+)?["']([^"']+)["']/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) out.add(m[1])
  return [...out]
}

export function firstDocComment(src: string): string | null {
  const m = src.match(/\/\*\*([\s\S]*?)\*\//)
  if (!m) return null
  const text = m[1]
    .split("\n")
    .map((l) => l.replace(/^\s*\*\s?/, "").trim())
    .filter((l) => l && !l.startsWith("@"))
    .join(" ")
    .trim()
  return text || null
}

export function humanName(file: string): string {
  return file
    .replace(/\.(tsx?|jsx?)$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
}

export function describeLegacyModule(
  file: string,
  src: string,
  stat: { size: number; mtime: Date },
  routes: string[],
): LegacyModuleInfo {
  const deps = importSpecifiers(src).filter((s) => !s.startsWith("."))
  return {
    id: file.replace(/\.(tsx?|jsx?)$/, ""),
    name: humanName(file),
    version: NOT_RECORDED,
    description: firstDocComment(src) || "No description in source",
    path: `${LEGACY_DIR.split(path.sep).join("/")}/${file}`,
    status: routes.length > 0 ? "mounted" : "available",
    dependencies: deps,
    lastModified: stat.mtime.toISOString(),
    size: formatBytes(stat.size),
    sizeBytes: stat.size,
    type: /\.(tsx|jsx)$/.test(file) ? "component" : "service",
    author: NOT_RECORDED,
    compatibility: [],
    routes,
  }
}

function walk(dir: string, out: string[]) {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p)
  }
}

/** Which app/ files import a given legacy module id. */
export function findRouteRefs(root: string, ids: string[]): Record<string, string[]> {
  const files: string[] = []
  walk(path.join(root, "app"), files)
  const refs: Record<string, string[]> = Object.fromEntries(ids.map((id) => [id, [] as string[]]))
  for (const f of files) {
    let src = ""
    try {
      src = fs.readFileSync(f, "utf8")
    } catch {
      continue
    }
    for (const spec of importSpecifiers(src)) {
      const m = spec.match(/CommandHub\/legacy\/([^/"']+)$/)
      if (m && refs[m[1]]) refs[m[1]].push(path.relative(root, f).split(path.sep).join("/"))
    }
  }
  return refs
}

export function scanLegacyModules(root = process.cwd()): { ok: true; dir: string; modules: LegacyModuleInfo[] } | { ok: false; error: string } {
  const dir = path.join(root, LEGACY_DIR)
  let names: string[]
  try {
    names = fs.readdirSync(dir).filter((n) => /\.(tsx?|jsx?)$/.test(n)).sort()
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  const ids = names.map((n) => n.replace(/\.(tsx?|jsx?)$/, ""))
  const refs = findRouteRefs(root, ids)
  const modules: LegacyModuleInfo[] = []
  for (const n of names) {
    const p = path.join(dir, n)
    try {
      const st = fs.statSync(p)
      modules.push(describeLegacyModule(n, fs.readFileSync(p, "utf8"), st, refs[n.replace(/\.(tsx?|jsx?)$/, "")] || []))
    } catch {
      /* unreadable file skipped */
    }
  }
  return { ok: true, dir: LEGACY_DIR.split(path.sep).join("/"), modules }
}
