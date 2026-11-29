#!/usr/bin/env node
/**
 * One-click installer for signed hub add-in packs (e.g. the Harmonic Resonance brain).
 *
 *   node scripts/install-addin.mjs <index.json> <id> [--hub <hub dir>] [--dry-run] [--force] [--allow-unsigned]
 *   e.g. node scripts/install-addin.mjs addin-packs/harmonic-index.json harmonic-resonance-brain
 *
 * Steps (stops on the first failure):
 *   1. verify <index.json>.sig (detached ed25519) against the TARGET hub's trust anchor
 *      (env REGISTRY_PUBLIC_KEY or <hub>/public/registry/registry.pub). --allow-unsigned is for local dev only.
 *   2. resolve <id> and its requires from the index, check each pack file's sha256 against the index
 *   3. check every file's sha256 inside each pack; paths must stay under lib/, app/, components/ (no "..")
 *   4. check the hub already has the pack's hostRequires
 *   5. write files: identical → skip; different → refuse unless --force (old copy kept as <file>.bak-<ts>)
 *   6. record install state in <hub>/local-data/harmonic/addins.json (or $HARMONIC_DATA_DIR) (mode 600) and print the rebuild step
 * The installer copies source files only; nothing is executed. Rebuild the hub image afterwards.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex")
const ALLOWED = /^(lib|app|components)\/[A-Za-z0-9_\-./[\]()]+$/

function pubKey(hub) {
  const env = process.env.REGISTRY_PUBLIC_KEY?.trim()
  if (env) return env.includes("BEGIN PUBLIC KEY") ? env : Buffer.from(env, "base64").toString("utf8")
  const p = path.join(hub, "public", "registry", "registry.pub")
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null
}

export function installAddin({ indexPath, id, hub = process.cwd(), dryRun = false, force = false, allowUnsigned = false, log = console.log }) {
  const dir = path.dirname(path.resolve(indexPath))
  const raw = fs.readFileSync(indexPath)
  const sigPath = `${indexPath}.sig`
  let signature = "unsigned"
  if (fs.existsSync(sigPath)) {
    const pem = pubKey(hub)
    if (!pem) throw new Error("no trust anchor: set REGISTRY_PUBLIC_KEY or add public/registry/registry.pub")
    const ok = crypto.verify(null, raw, crypto.createPublicKey(pem), Buffer.from(fs.readFileSync(sigPath, "utf8").trim(), "base64"))
    if (!ok) throw new Error("index signature INVALID — refusing to install")
    signature = "verified"
  } else if (!allowUnsigned) throw new Error("index is unsigned — sign it with scripts/sign-registry.mjs (or pass --allow-unsigned for local dev)")
  log(`index signature: ${signature}`)

  const index = JSON.parse(raw.toString("utf8"))
  if (index.format !== "hub-addin-index/v1") throw new Error(`unknown index format ${index.format}`)
  const byId = new Map(index.packs.map((p) => [p.id, p]))
  const order = []
  const visit = (x, stack = []) => {
    if (order.includes(x)) return
    if (stack.includes(x)) throw new Error(`dependency cycle at ${x}`)
    const p = byId.get(x)
    if (!p) throw new Error(`'${x}' not in index`)
    for (const r of p.requires ?? []) visit(r, [...stack, x])
    order.push(x)
  }
  visit(id)

  const missingHost = (index.hostRequires ?? []).filter((f) => !fs.existsSync(path.join(hub, f)))
  if (missingHost.length) throw new Error(`hub is missing host files: ${missingHost.join(", ")}`)

  const writes = new Map()
  const packs = []
  for (const x of order) {
    const meta = byId.get(x)
    const packRaw = fs.readFileSync(path.join(dir, meta.file))
    if (sha(packRaw) !== meta.sha256) throw new Error(`${meta.file}: sha256 does not match the index`)
    const pack = JSON.parse(packRaw.toString("utf8"))
    if (pack.format !== "hub-addin-pack/v1" || pack.manifest?.id !== x) throw new Error(`${meta.file}: bad pack`)
    for (const f of pack.files) {
      if (!ALLOWED.test(f.path) || f.path.split("/").includes("..")) throw new Error(`${meta.file}: path not allowed ${f.path}`)
      const buf = Buffer.from(f.b64, "base64")
      if (sha(buf) !== f.sha256 || buf.length !== f.bytes) throw new Error(`${meta.file}: ${f.path} hash mismatch`)
      writes.set(f.path, buf)
    }
    packs.push(pack.manifest)
  }

  const plan = { add: [], same: [], conflict: [] }
  for (const [p, buf] of writes) {
    const target = path.join(hub, p)
    if (!fs.existsSync(target)) plan.add.push(p)
    else if (sha(fs.readFileSync(target)) === sha(buf)) plan.same.push(p)
    else plan.conflict.push(p)
  }
  log(`plan: ${order.join(" → ")} · new ${plan.add.length} · identical ${plan.same.length} · differing ${plan.conflict.length}`)
  if (plan.conflict.length && !force) throw new Error(`files differ in the hub (re-run with --force to replace, backups kept): ${plan.conflict.join(", ")}`)
  if (dryRun) return { ok: true, dryRun: true, order, plan, signature }

  const ts = new Date().toISOString().replace(/[:.]/g, "-")
  for (const p of [...plan.add, ...plan.conflict]) {
    const target = path.join(hub, p)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (fs.existsSync(target)) fs.copyFileSync(target, `${target}.bak-${ts}`)
    fs.writeFileSync(target, writes.get(p))
  }
  const statePath = path.join(process.env.HARMONIC_DATA_DIR?.trim() || path.join(hub, "local-data", "harmonic"), "addins.json")
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {}
  const ids = packs.flatMap((m) => (m.includes ? m.includes : [m.id]))
  for (const x of ids) state[x] = { installed: true, enabled: true, installedAt: state[x]?.installedAt ?? new Date().toISOString() }
  fs.mkdirSync(path.dirname(statePath), { recursive: true, mode: 0o700 })
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 })
  log(`installed ${ids.join(", ")} — rebuild the hub (npm run build, or docker build) to load the new code`)
  return { ok: true, dryRun: false, order, plan, signature, installed: ids }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2)
  const flag = (f) => a.includes(f)
  const opt = (f) => (a.includes(f) ? a[a.indexOf(f) + 1] : undefined)
  const pos = a.filter((x, i) => !x.startsWith("--") && a[i - 1] !== "--hub")
  if (pos.length < 2) {
    console.error("usage: node scripts/install-addin.mjs <index.json> <id> [--hub dir] [--dry-run] [--force] [--allow-unsigned]")
    process.exit(2)
  }
  try {
    installAddin({ indexPath: pos[0], id: pos[1], hub: path.resolve(opt("--hub") ?? process.cwd()), dryRun: flag("--dry-run"), force: flag("--force"), allowUnsigned: flag("--allow-unsigned") })
  } catch (e) {
    console.error(`install FAILED: ${e.message}`)
    process.exit(1)
  }
}
