#!/usr/bin/env node
/**
 * AURORA BLACK parity map: compares the pre-rebuild snapshot (git ref, default 103d22c) with the
 * working tree for every page route, API route, lib module and sidebar nav item.
 * Writes docs/AURORA_BLACK_PARITY.md and tests/fixtures/aurora-parity-baseline.json.
 * Exit 1 if anything from the baseline is missing (no silent drops).
 */
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

// One or more refs, comma separated; the baseline is their UNION (e.g. snapshot + last committed tree).
const BASE = process.argv[2] || process.env.AURORA_PARITY_BASE || "103d22c,5c02036"
const BASES = BASE.split(",").map((s) => s.trim()).filter(Boolean)
const root = process.cwd()
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })

const toRoute = (f, kind) =>
  "/" +
  f
    .replace(/^app\//, "")
    .replace(new RegExp(`/?${kind}\\.(tsx|ts|jsx|js)$`), "")
    .split("/")
    .filter((s) => !/^\(.*\)$/.test(s))
    .join("/")

function inventory(files, readFile) {
  const pages = files.filter((f) => /^app\/.*page\.(tsx|ts|jsx|js)$/.test(f)).map((f) => ({ route: toRoute(f, "page"), file: f }))
  const apis = files.filter((f) => /^app\/api\/.*route\.(ts|js)$/.test(f)).map((f) => ({ route: toRoute(f, "route"), file: f }))
  const modules = [...new Set(files.filter((f) => /^lib\/[^/]+/.test(f)).map((f) => f.split("/").slice(0, 2).join("/").replace(/\.(tsx?|jsx?)$/, "")))].sort()
  const sidebar = readFile("components/layout/sidebar.tsx") || ""
  const nav = [...new Set([...sidebar.matchAll(/href:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]))].sort()
  return { pages, apis, modules, nav }
}

function invAt(ref) {
  const files = git("ls-tree", "-r", "--name-only", ref).split("\n").filter(Boolean)
  return inventory(files, (p) => {
    try {
      return git("show", `${ref}:${p}`)
    } catch {
      return null
    }
  })
}
const uniqBy = (arr, k) => [...new Map(arr.map((x) => [k ? x[k] : x, x])).values()].sort((a, b) => String(k ? a[k] : a).localeCompare(String(k ? b[k] : b)))
const invs = BASES.map(invAt)
const base = {
  pages: uniqBy(invs.flatMap((i) => i.pages), "route"),
  apis: uniqBy(invs.flatMap((i) => i.apis), "route"),
  modules: uniqBy(invs.flatMap((i) => i.modules)),
  nav: uniqBy(invs.flatMap((i) => i.nav)),
}
const curFiles = git("ls-files", "--cached", "--others", "--exclude-standard").split("\n").filter(Boolean).filter((f) => fs.existsSync(path.join(root, f)))
const cur = inventory(curFiles, (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : null))
// AURORA BLACK restructure: the nav now comes from lib/aurora/ia.ts (sidebar renders it).
if (fs.existsSync(path.join(root, "lib/aurora/ia.ts"))) {
  const ia = fs.readFileSync(path.join(root, "lib/aurora/ia.ts"), "utf8")
  cur.nav = [...new Set([...ia.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]))].sort()
}
const routeMap = fs.existsSync(path.join(root, "config/aurora/route-map.json")) ? JSON.parse(fs.readFileSync(path.join(root, "config/aurora/route-map.json"), "utf8")) : { redirects: [] }

function diff(a, b, key) {
  const bs = new Set(b.map((x) => (key ? x[key] : x)))
  const as = new Set(a.map((x) => (key ? x[key] : x)))
  return { kept: a.filter((x) => bs.has(key ? x[key] : x)), missing: a.filter((x) => !bs.has(key ? x[key] : x)), added: b.filter((x) => !as.has(key ? x[key] : x)) }
}
// Nav hrefs that next.config.mjs redirects to a nav href still present count as kept (moved, not dropped).
const nextCfg = fs.existsSync(path.join(root, "next.config.mjs")) ? fs.readFileSync(path.join(root, "next.config.mjs"), "utf8") : ""
const navRedirects = Object.fromEntries([
  ...[...nextCfg.matchAll(/source:\s*"([^"]+)",\s*destination:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]),
  ...routeMap.redirects.map((r) => [r.source, r.destination]),
])
const stripQ = (h) => h.split(/[?#]/)[0] || "/"
const curRoutes = new Set(cur.pages.map((p) => p.route))
const d = {
  pages: diff(base.pages, cur.pages, "route"),
  apis: diff(base.apis, cur.apis, "route"),
  modules: diff(base.modules, cur.modules),
  nav: diff(base.nav, cur.nav),
}
const curNavPaths = new Set(cur.nav.map(stripQ))
d.nav.redirected = d.nav.missing.filter((h) => (navRedirects[stripQ(h)] && curNavPaths.has(stripQ(navRedirects[stripQ(h)]))) || curNavPaths.has(stripQ(h)))
d.pages.redirected = d.pages.missing.filter((p) => navRedirects[p.route] && (curRoutes.has(stripQ(navRedirects[p.route])) || curRoutes.has(stripQ(navRedirects[p.route]) + "/[[...slug]]")))
d.pages.missing = d.pages.missing.filter((p) => !d.pages.redirected.includes(p))
d.pages.kept = [...d.pages.kept, ...d.pages.redirected]
d.nav.missing = d.nav.missing.filter((h) => !d.nav.redirected.includes(h))
d.nav.kept = [...d.nav.kept, ...d.nav.redirected]

// t1756u: user-ordered removals are recorded exceptions, not parity failures.
const userRemoved = fs.existsSync(path.join(root, "config/aurora/user-removed.json"))
  ? JSON.parse(fs.readFileSync(path.join(root, "config/aurora/user-removed.json"), "utf8"))
  : { pages: [], apis: [], modules: [], nav: [], reason: "" }
const removedKey = { pages: "file", apis: "file", modules: null, nav: null }
for (const k of ["pages", "apis", "modules", "nav"]) {
  const list = new Set(userRemoved[k] || [])
  const ident = (x) => (k === "pages" || k === "apis" ? x.file : x)
  d[k].removed = d[k].missing.filter((x) => list.has(ident(x)))
  d[k].missing = d[k].missing.filter((x) => !list.has(ident(x)))
}


// Duplicate / overlapping surfaces: kept side by side (add-only), consolidated via shared libs where noted.
const DUPES = [
  ["/file-browser", "/file-explorer", "two file UIs; both kept"],
  ["/intelligence/recruit", "/intelligence/recruitment", "same domain; both kept"],
  ["/companion", "/device-bridge-mobile", "device-bridge-mobile mirrors companion sub-pages; both kept"],
  ["/terminal", "/linux-terminal", "terminal variants (also /windows-terminal, /terminal-dashboard, /command-prompt, /conscious-terminal)"],
  ["/twin", "/operator-twin", "operator assistant surfaces; UI label now 'OBSIDIAN TWIN' (alias: Operator Assistant)"],
  ["/offsec/osint", "/intelligence/osint", "OSINT in two suites; both kept"],
  ["/hub", "/command-hub", "hub home variants (also /dashboard, /)"],
]

const fixture = {
  base: BASE,
  generatedAt: new Date().toISOString(),
  pages: base.pages.map((p) => p.file),
  apis: base.apis.map((p) => p.file),
  modules: base.modules,
  nav: base.nav,
  navRedirects: Object.fromEntries(d.nav.redirected.map((h) => [h, navRedirects[h]])),
}
fs.mkdirSync(path.join(root, "tests", "fixtures"), { recursive: true })
fs.writeFileSync(path.join(root, "tests", "fixtures", "aurora-parity-baseline.json"), JSON.stringify(fixture, null, 2) + "\n")

const row = (r, status) => `| \`${r.route ?? r}\` | \`${r.route ?? r}\` | ${status} |`
const md = [
  "# AURORA BLACK — Parity map",
  "",
  `Baseline: \`${BASE}\` (union: G18 snapshot 103d22c + last committed 5c02036; see docs/AURORA_BLACK_SNAPSHOT_RESTORE.md). Generated by \`node scripts/aurora/parity-map.mjs\` on ${fixture.generatedAt}.`,
  "Rule: ADD-ONLY, except user-ordered removals listed in `config/aurora/user-removed.json` (t1756u). Those are recorded exceptions, not parity failures. Enforced by `tests/aurora-parity.test.ts`.",
  "",
  "## Counts",
  "",
  "| Surface | Baseline | Now | Kept | Added | Missing |",
  "|---|---|---|---|---|---|",
  ...["pages", "apis", "modules", "nav"].map((k) => `| ${k} | ${base[k].length} | ${cur[k].length} | ${d[k].kept.length} | ${d[k].added.length} | ${d[k].missing.length} |`),
  "",
  "## User-ordered removals (t1756u)",
  "",
  userRemoved.reason || "see config/aurora/user-removed.json",
  "",
  "| Surface | Item | Status |",
  "|---|---|---|",
  ...["pages", "apis", "modules", "nav"].flatMap((k) => (d[k].removed || []).map((m) => `| ${k} | \`${m.route ?? m.file ?? m}\` | removed (t1756u) |`)),
  "",
  "## Gaps (missing from baseline)",
  "",
  ...(["pages", "apis", "modules", "nav"].some((k) => d[k].missing.length)
    ? ["pages", "apis", "modules", "nav"].flatMap((k) => d[k].missing.map((m) => `- ${k}: \`${m.route ?? m}\``))
    : ["None."]),
  "",
  "## Added in AURORA BLACK",
  "",
  ...["pages", "apis", "modules", "nav"].flatMap((k) => d[k].added.map((m) => `- ${k}: \`${m.route ?? m}\``)),
  "",
  "## Duplicate / overlapping surfaces",
  "",
  "These were identified for consolidation. Under the add-only rule both routes stay reachable; none was removed.",
  "",
  "| A | B | Note |",
  "|---|---|---|",
  ...DUPES.map(([a, b, n]) => `| \`${a}\` | \`${b}\` | ${n} |`),
  "",
  "## Page routes (old → new)",
  "",
  "| Old | New | Status |",
  "|---|---|---|",
  ...base.pages.map((p) => (d.pages.redirected.includes(p) ? `| \`${p.route}\` | \`${navRedirects[p.route]}\` | moved/merged (301) |` : row(p, d.pages.removed?.includes(p) ? "removed (t1756u)" : d.pages.missing.includes(p) ? "MISSING" : "kept"))),
  ...d.pages.added.map((p) => `| — | \`${p.route}\` | added |`),
  "",
  "## API routes (old → new)",
  "",
  "| Old | New | Status |",
  "|---|---|---|",
  ...base.apis.map((p) => row(p, d.apis.removed?.includes(p) ? "removed (t1756u)" : d.apis.missing.includes(p) ? "MISSING" : "kept")),
  ...d.apis.added.map((p) => `| — | \`${p.route}\` | added |`),
  "",
  "## Lib modules (old → new)",
  "",
  "| Old | New | Status |",
  "|---|---|---|",
  ...base.modules.map((m) => row(m, d.modules.removed?.includes(m) ? "removed (t1756u)" : d.modules.missing.includes(m) ? "MISSING" : "kept")),
  ...d.modules.added.map((m) => `| — | \`${m}\` | added |`),
  "",
  "## Sidebar nav hrefs (old → new)",
  "",
  "| Old | New | Status |",
  "|---|---|---|",
  ...base.nav.map((m) => (d.nav.redirected.includes(m) ? `| \`${m}\` | \`${navRedirects[m]}\` | kept (next.config redirect) |` : row(m, d.nav.missing.includes(m) ? "MISSING" : "kept"))),
  ...d.nav.added.map((m) => `| — | \`${m}\` | added |`),
  "",
].join("\n")
fs.writeFileSync(path.join(root, "docs", "AURORA_BLACK_PARITY.md"), md)
const missing = ["pages", "apis", "modules", "nav"].reduce((a, k) => a + d[k].missing.length, 0)
console.log(JSON.stringify({ base: BASE, counts: Object.fromEntries(["pages", "apis", "modules", "nav"].map((k) => [k, { base: base[k].length, now: cur[k].length, added: d[k].added.length, missing: d[k].missing.length }])) }, null, 2))
process.exit(missing ? 1 : 0)
