#!/usr/bin/env node
/**
 * AURORA BLACK route smoke against a running instance (default http://127.0.0.1:3200).
 *  1. Every page route WITHOUT a session  -> expect 307/308 redirect to /boot (portal/boot pages: 200)
 *  2. Every page route WITH a session     -> expect 200
 *  3. Every API route exporting GET, no token -> expect the route's guard (401/403/503 scoped-not-configured)
 *     or 200 for @public-route handlers; any 5xx other than 501/503 is a failure.
 *  4. Key APIs WITH tokens -> expect 200.
 * Session: pass AURORA_SMOKE_COOKIE="aurora_session=..." (from scripts/aurora/smoke-login.mjs).
 * Tokens: HUB_API_TOKEN / HUB_APPROVER_TOKEN read from the environment (never printed).
 * Writes docs/aurora-route-smoke.json. Exit 1 on any failure.
 */
import fs from "node:fs"
import path from "node:path"

const BASE = (process.env.AURORA_SMOKE_URL || process.argv[2] || "http://127.0.0.1:3200").replace(/\/$/, "")
const COOKIE = process.env.AURORA_SMOKE_COOKIE || ""
const HUB = process.env.HUB_API_TOKEN || ""
const APPROVER = process.env.HUB_APPROVER_TOKEN || ""
const root = process.cwd()

function walk(dir, name, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, name, out)
    else if (name.test(e.name)) out.push(path.relative(root, p).split(path.sep).join("/"))
  }
  return out
}
const SAMPLE = { token: "SMOKETEST", id: "smoke", slug: "", engine: "axios", deviceId: "none", module: "heimdall", transform: "none", name: "none", provider: "none" }
function fill(route) {
  return route
    .replace(/\/\[\[\.\.\.(\w+)\]\]/g, "")
    .replace(/\[\.\.\.(\w+)\]/g, (_, k) => SAMPLE[k] ?? "x")
    .replace(/\[(\w+)\]/g, (_, k) => SAMPLE[k] ?? "x")
}
const toRoute = (f, kind) => "/" + f.replace(/^app\//, "").replace(new RegExp(`/?${kind}\\.(tsx|ts)$`), "").split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/")
// Pages that next.config.mjs redirects elsewhere (moved, e.g. /companion/bridge -> /device-bridge-mobile/bridge).
const nextCfg = fs.existsSync(path.join(root, "next.config.mjs")) ? fs.readFileSync(path.join(root, "next.config.mjs"), "utf8") : ""
const CFG_REDIRECTS = Object.fromEntries([...nextCfg.matchAll(/source:\s*"([^"]+)",\s*destination:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]))
const movedOk = (r, x) => Boolean(CFG_REDIRECTS[r]) && (x.status === 307 || x.status === 308) && String(x.location || "").endsWith(CFG_REDIRECTS[r])
const PUBLIC_PAGES = (r) => (r.startsWith("/black-aurora") && !r.startsWith("/black-aurora/admin") && !r.startsWith("/black-aurora/report")) || r.startsWith("/boot")

async function get(url, headers = {}) {
  const t0 = Date.now()
  try {
    const r = await fetch(url, { redirect: "manual", headers, signal: AbortSignal.timeout(60_000) })
    return { status: r.status, location: r.headers.get("location"), ms: Date.now() - t0 }
  } catch (e) {
    return { status: 0, error: e.name, ms: Date.now() - t0 }
  }
}

const results = { base: BASE, at: new Date().toISOString(), pagesAnon: [], pagesSession: [], apisAnon: [], apisAuthed: [], failures: [] }
const pages = walk(path.join(root, "app"), /^page\.tsx?$/).map((f) => toRoute(f, "page")).sort()
for (const r of pages) {
  const url = BASE + (fill(r) || "/")
  const a = await get(url)
  const okA = movedOk(r, a) || (PUBLIC_PAGES(r) ? a.status === 200 : (a.status === 307 || a.status === 308) && String(a.location || "").includes("/boot"))
  results.pagesAnon.push({ route: r, ...a, ok: okA })
  if (!okA) results.failures.push({ kind: "page-anon", route: r, ...a })
  if (COOKIE) {
    const s = await get(url, { cookie: COOKIE })
    const okS = s.status === 200 || movedOk(r, s)
    results.pagesSession.push({ route: r, ...s, ok: okS })
    if (!okS) results.failures.push({ kind: "page-session", route: r, ...s })
  }
}

const apiFiles = walk(path.join(root, "app", "api"), /^route\.ts$/)
for (const f of apiFiles.sort()) {
  const src = fs.readFileSync(path.join(root, f), "utf8")
  if (!/export\s+(async\s+)?function\s+GET\b|export\s+const\s+GET\b|export\s*\{[^}]*\bGET\b/.test(src)) continue
  const r = toRoute(f, "route")
  const pub = src.includes("@public-route")
  const a = await get(BASE + fill(r))
  const ok = a.status > 0 && (a.status < 500 || a.status === 501 || a.status === 503) && (pub || [401, 403, 404, 405, 503, 501, 400, 200].includes(a.status))
  results.apisAnon.push({ route: r, public: pub, ...a, ok })
  if (!ok) results.failures.push({ kind: "api-anon", route: r, ...a })
}

// AURORA BLACK restructure: every old route must 301 to its new home, and the new home must load (with session).
results.redirects = []
const ROUTE_MAP = fs.existsSync(path.join(root, "config/aurora/route-map.json")) ? JSON.parse(fs.readFileSync(path.join(root, "config/aurora/route-map.json"), "utf8")) : { redirects: [] }
for (const r of ROUTE_MAP.redirects.filter((x) => !x.source.includes(":"))) {
  const a = await get(BASE + r.source)
  const loc = String(a.location || "")
  const okR = (a.status === 301 || a.status === 308) && (loc === r.destination || loc.endsWith(r.destination))
  let dest = null
  if (COOKIE) dest = await get(BASE + r.destination, { cookie: COOKIE })
  const ok = okR && (!COOKIE || dest.status === 200)
  results.redirects.push({ source: r.source, destination: r.destination, status: a.status, location: loc, destStatus: dest?.status ?? null, ok })
  if (!ok) results.failures.push({ kind: "redirect", route: r.source, status: a.status, location: loc, destStatus: dest?.status ?? null })
}

const KEY = [
  ["/api/aurora/auth/session", {}],
  ["/api/aurora/node", {}],
  ["/api/hub-skills", HUB ? { authorization: `Bearer ${HUB}` } : null],
  ["/api/ai-chat/conversations", HUB ? { authorization: `Bearer ${HUB}` } : null],
  ["/api/modules", HUB ? { authorization: `Bearer ${HUB}` } : null],
  ["/api/heimdall/health", HUB ? { authorization: `Bearer ${HUB}` } : null],
  ["/api/black-aurora/invites", APPROVER ? { authorization: `Bearer ${APPROVER}` } : null],
  ["/api/aurora/pods", APPROVER ? { authorization: `Bearer ${APPROVER}` } : null],
]
for (const [r, h] of KEY) {
  if (!h) {
    results.apisAuthed.push({ route: r, skipped: "token not set in env" })
    continue
  }
  const a = await get(BASE + r, h)
  const ok = a.status === 200
  results.apisAuthed.push({ route: r, ...a, ok })
  if (!ok) results.failures.push({ kind: "api-authed", route: r, ...a })
}

const summary = {
  pagesAnon: `${results.pagesAnon.filter((x) => x.ok).length}/${results.pagesAnon.length}`,
  pagesSession: COOKIE ? `${results.pagesSession.filter((x) => x.ok).length}/${results.pagesSession.length}` : "skipped (no cookie)",
  apisAnon: `${results.apisAnon.filter((x) => x.ok).length}/${results.apisAnon.length}`,
  apisAuthed: `${results.apisAuthed.filter((x) => x.ok).length}/${results.apisAuthed.filter((x) => !x.skipped).length}`,
  redirects: `${results.redirects.filter((x) => x.ok).length}/${results.redirects.length}`,
  failures: results.failures.length,
}
results.summary = summary
fs.mkdirSync(path.join(root, "docs"), { recursive: true })
fs.writeFileSync(path.join(root, "docs", "aurora-route-smoke.json"), JSON.stringify(results, null, 2) + "\n")
console.log(JSON.stringify(summary, null, 2))
if (results.failures.length) console.log(JSON.stringify(results.failures.slice(0, 40), null, 2))
process.exit(results.failures.length ? 1 : 0)
