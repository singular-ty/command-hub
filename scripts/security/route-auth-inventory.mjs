#!/usr/bin/env node
/**
 * Static route-auth inventory: for every app/api/** route.ts, list exported HTTP handlers and
 * whether the file references a recognised auth guard. Used by tests/route-auth-inventory.test.ts
 * to fail CI when a new route ships without a guard (Heimdall negative-space watch point).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"

export const GUARDS = [
  "requireHubAuth", "shdlAuth", "requireCompanionAuth", "guardSignalFrame", "guardAdb",
  "isHubAuthorized", "requireSensorSignature",
  "requireScopedToken", "readTwilioWebhook", "verifyHiveSecret", "requireWebhookSecret",
]
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name === "route.ts" || e.name === "route.tsx") out.push(p)
  }
  return out
}

/** Split a route file into handler bodies and report guard presence per handler. */
export function inventory(root = process.cwd()) {
  const files = walk(path.join(root, "app", "api"))
  const rows = []
  function classifyFile(f) {
    const src = fs.readFileSync(f, "utf8")
    const handlers = {}
    // local helper functions (or consts) whose body references a guard count as guards
    const localGuards = []
    const fnRe = /(?:^|\n)(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(|(?:^|\n)const\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?\(/g
    let fm
    while ((fm = fnRe.exec(src))) {
      const name = fm[1] || fm[2]
      const tail = src.slice(fm.index + 1)
      const nx = tail.search(/\n(?:export\s|async\s+function\s|function\s|const\s)/)
      const fbody = nx === -1 ? tail : tail.slice(0, nx)
      if (GUARDS.some((g) => fbody.includes(g))) localGuards.push(name)
    }
    for (const m of METHODS) {
      const re = new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\s*\\(|export\\s+const\\s+${m}\\s*=|export\\s*\\{[^}]*\\b${m}\\b`)
      const hit = re.exec(src)
      if (!hit) continue
      // body = from this export to the next "export" (or EOF)
      const rest = src.slice(hit.index + 1)
      const next = rest.search(/\nexport\s/)
      const body = next === -1 ? rest : rest.slice(0, next)
      const reexport = /export\s*\{/.test(hit[0])
      if (reexport) {
        const from = /export\s*\{[^}]*\}\s*from\s*["']([^"']+)["']/.exec(src.slice(hit.index))
        if (from && from[1].startsWith(".")) {
          const target = path.resolve(path.dirname(f), from[1]) + ".ts"
          const tr = classifyFile(target)
          handlers[m] = tr[m] ?? "OPEN"
          continue
        }
      }
      const guarded = GUARDS.some((g) => body.includes(g)) ||
        localGuards.some((n) => new RegExp(`\\b${n}\\s*\\(`).test(body)) || (reexport && GUARDS.some((g) => src.includes(g)))
      const pub = /@public-route\b/.test(src)
      handlers[m] = guarded ? "AUTH" : pub ? "PUBLIC" : "OPEN"
    }
    return handlers
  }
  for (const f of files) {
    const route = "/" + path.relative(path.join(root, "app"), path.dirname(f)).split(path.sep).join("/")
    rows.push({ route, file: path.relative(root, f), handlers: classifyFile(f) })
  }
  return rows.sort((a, b) => a.route.localeCompare(b.route))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = inventory()
  for (const r of rows) console.log(`${r.route} ${Object.entries(r.handlers).map(([m, s]) => `${m}:${s}`).join(" ")}`)
  const open = rows.filter((r) => Object.values(r.handlers).some((s) => s === "OPEN"))
  console.error(`routes=${rows.length} with_open_handlers=${open.length}`)
}
