#!/usr/bin/env node
/**
 * Pack the Companion AI twin add-ins for publishing to other hubs.
 *
 *   node scripts/companion-addins-pack.mjs [--out addin-packs]
 *
 * Writes, per add-in and for the whole-brain bundle:
 *   <out>/<id>-<version>.hubaddin.json   { format, manifest, hostRequires, files:[{path, sha256, bytes, b64}] }
 *   <out>/companion-index.json            { format, generatedAt, packs:[{id, version, file, sha256, requires}] }
 * Then sign the index (operator key, never committed):
 *   node scripts/sign-registry.mjs <out>/companion-index.json      → <out>/companion-index.json.sig
 * Install on another hub with scripts/install-addin.mjs.
 *
 * Checks before packing (fails loudly): every relative import of an add-in's files is shipped by that add-in or
 * one of its (transitive) requires; every "@/..." import outside the companion tree is listed in hostRequires.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"

const ROOT = process.cwd()
const args = process.argv.slice(2)
const OUT = path.resolve(ROOT, args.includes("--out") ? args[args.indexOf("--out") + 1] : "addin-packs")
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "lib/companion-ai/addins.manifest.json"), "utf8"))
export const BUNDLE_ID = "companion-ai-twin"

const addins = MANIFEST.addins.map((a) => ({ ...MANIFEST.defaults, ...a }))
const byId = new Map(addins.map((a) => [a.id, a]))

function closure(id, seen = new Set()) {
  if (seen.has(id)) return seen
  seen.add(id)
  for (const r of byId.get(id)?.requires ?? []) closure(r, seen)
  return seen
}

function importsOf(file) {
  if (!/\.(ts|tsx|mjs|js)$/.test(file)) return { rel: [], host: [] }
  const src = fs.readFileSync(path.join(ROOT, file), "utf8")
  const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)].map((m) => m[1])
  const rel = []
  const host = []
  for (const s of specs) {
    let target = null
    if (s.startsWith("./") || s.startsWith("../")) target = path.posix.normalize(path.posix.join(path.posix.dirname(file), s))
    else if (s.startsWith("@/")) target = s.slice(2)
    else continue
    const resolved = [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`].find((c) => fs.existsSync(path.join(ROOT, c)) && fs.statSync(path.join(ROOT, c)).isFile())
    if (!resolved) throw new Error(`${file}: cannot resolve import "${s}"`)
    if (resolved.startsWith("lib/companion-ai/") || resolved.startsWith("app/api/companion/ai") || resolved.startsWith("components/companion-ai/") || resolved.startsWith("knowledge/companion/") || resolved.startsWith("deploy/companion-sandbox/") || resolved.startsWith("scripts/companion/")) rel.push(resolved)
    else host.push(resolved)
  }
  return { rel, host }
}

export function checkAddins() {
  const problems = []
  const hostRequires = new Set()
  for (const a of addins) {
    const shipped = new Set([...closure(a.id)].flatMap((x) => byId.get(x).files))
    for (const f of a.files) {
      if (!fs.existsSync(path.join(ROOT, f))) { problems.push(`${a.id}: missing file ${f}`); continue }
      const { rel, host } = importsOf(f)
      for (const r of rel) if (!shipped.has(r)) problems.push(`${a.id}: ${f} imports ${r}, not shipped by ${a.id} or its requires`)
      for (const h of host) hostRequires.add(h)
    }
  }
  return { problems, hostRequires: [...hostRequires].sort() }
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex")

function pack(id, ids, hostRequires) {
  const files = [...new Set(ids.flatMap((x) => byId.get(x).files))].sort()
  const manifest = id === BUNDLE_ID
    ? { ...MANIFEST.defaults, id, name: "Companion AI twin (all add-ins)", description: "Local AI twin: chat engine, encrypted glyph/spiral memory, permission layer, knowledge packs, sandbox, web, hub twin, curriculum.", permissions: ["ai", "read", "ui", "ops"], requires: [], includes: ids, actions: [], files }
    : byId.get(id)
  return {
    format: "hub-addin-pack/v1",
    manifest,
    hostRequires,
    files: files.map((f) => {
      const buf = fs.readFileSync(path.join(ROOT, f))
      return { path: f, sha256: sha(buf), bytes: buf.length, b64: buf.toString("base64") }
    }),
  }
}

function main() {
  const { problems, hostRequires } = checkAddins()
  if (problems.length) {
    console.error("add-in check FAILED:\n  " + problems.join("\n  "))
    process.exit(1)
  }
  fs.mkdirSync(OUT, { recursive: true })
  const packs = []
  const bundleIds = addins.filter((a) => !a.experimental).map((a) => a.id)
  for (const [id, ids] of [...addins.map((a) => [a.id, [a.id]]), [BUNDLE_ID, bundleIds]]) {
    const p = pack(id, ids, hostRequires)
    const file = `${id}-${p.manifest.version}.hubaddin.json`
    const raw = JSON.stringify(p, null, 1) + "\n"
    fs.writeFileSync(path.join(OUT, file), raw)
    packs.push({ id, version: p.manifest.version, file, sha256: sha(Buffer.from(raw)), requires: p.manifest.requires ?? [], files: p.files.length })
  }
  const index = { format: "hub-addin-index/v1", generatedAt: new Date().toISOString(), hostRequires, packs }
  fs.writeFileSync(path.join(OUT, "companion-index.json"), JSON.stringify(index, null, 2) + "\n")
  console.log(`packed ${packs.length} add-in packs → ${path.relative(ROOT, OUT)}/ (index companion-index.json, unsigned)`)
  console.log(`sign: node scripts/sign-registry.mjs ${path.relative(ROOT, OUT)}/companion-index.json`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
