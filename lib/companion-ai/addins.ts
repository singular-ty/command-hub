/**
 * Companion AI as modular hub add-ins (marketplace + one-click install). Mirrors lib/harmonic/addins.ts (GB-81):
 * built-in code, so install/enable is a local runtime switch — PLUS a real installer step where an add-in needs one
 * (build/scrub a knowledge pack, download MITRE ATT&CK, health-check the sandbox). Cross-hub publishing uses
 * scripts/companion-addins-pack.mjs + scripts/install-addin.mjs (signed index, sha256 per file).
 * State: local-data/companion/addins.json (mode 600). No state = everything enabled (capabilities stay OFF in the
 * permission layer regardless).
 */
import fs from "node:fs"
import path from "node:path"
import type { PluginManifest } from "@/lib/modules/plugin-sdk"
import manifest from "./addins.manifest.json"
import { companionDataDir } from "./config"
import { sandboxHealth } from "./sandbox"
// @ts-ignore — plain ESM
import * as corpus from "./core/corpus.mjs"
// @ts-ignore
import { MITRE_URL, mitreToChunks } from "./core/mitre.mjs"

export interface CompanionAddin extends PluginManifest {
  category: "companion"
  requires: string[]
  hostRequires?: string[]
  actions: string[]
  files: string[]
  installer: string | null
  status: "RUNNABLE" | "PARTIAL" | "PLANNED"
}

export const COMPANION_BUNDLE_ID = "companion-ai-twin"
export const COMPANION_ADDINS: CompanionAddin[] = (manifest.addins as unknown as CompanionAddin[]).map((a) => ({ ...(manifest.defaults as object), ...a }) as CompanionAddin)
const BY_ID = new Map(COMPANION_ADDINS.map((a) => [a.id, a]))

type State = Record<string, { installed: boolean; enabled: boolean; installedAt?: string; lastInstall?: unknown }>
const statePath = () => path.join(companionDataDir(), "addins.json")

export function readState(): State {
  let s: State = {}
  try {
    s = JSON.parse(fs.readFileSync(statePath(), "utf8"))
  } catch {
    /* defaults */
  }
  const out: State = {}
  for (const a of COMPANION_ADDINS) out[a.id] = s[a.id] ?? { installed: true, enabled: true }
  return out
}
function writeState(s: State) {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true, mode: 0o700 })
  fs.writeFileSync(statePath(), JSON.stringify(s, null, 2), { mode: 0o600 })
}

export function isEnabled(id: string) {
  const s = readState()[id]
  return Boolean(s?.installed && s.enabled)
}

export function installOrder(id: string): string[] {
  const out: string[] = []
  const visit = (x: string, stack: string[]) => {
    if (out.includes(x)) return
    if (stack.includes(x)) throw new Error(`dependency cycle at ${x}`)
    const a = BY_ID.get(x)
    if (!a) throw new Error(`unknown add-in ${x}`)
    for (const r of a.requires) visit(r, [...stack, x])
    out.push(x)
  }
  visit(id, [])
  return out
}

export async function downloadMitre(fetchImpl: typeof fetch = fetch) {
  const dir = path.join(process.cwd(), "local-data", "companion", "sources")
  const r = await fetchImpl(MITRE_URL, { signal: AbortSignal.timeout(180_000) })
  if (!r.ok) return { ok: false, error: `MITRE download HTTP ${r.status}` }
  const raw = await r.text()
  const parsed = mitreToChunks(JSON.parse(raw))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir, "enterprise-attack.json"), raw, { mode: 0o600 })
  return { ok: true, bytes: raw.length, counts: parsed.counts, spec: parsed.spec }
}

/** Run an add-in's real installer step (if any). */
export async function runInstaller(id: string): Promise<{ ok: boolean; detail: unknown }> {
  const a = BY_ID.get(id)
  if (!a || !a.installer) return { ok: true, detail: "no installer step (built-in code)" }
  if (a.installer.startsWith("pack:")) {
    const r = corpus.buildCorpus({ packs: [a.installer.slice(5)] })
    return { ok: r.ok, detail: r.ok ? r.report?.packs : r }
  }
  if (a.installer === "mitre") {
    const d = await downloadMitre()
    if (!d.ok) return { ok: false, detail: d }
    const r = corpus.buildCorpus({ packs: ["mitre-attack"] })
    return { ok: r.ok, detail: { download: d, index: r.ok ? r.report?.packs : r } }
  }
  if (a.installer === "sandbox") {
    const h = await sandboxHealth()
    return { ok: h.ok, detail: h.ok ? h : { ...h, hostStep: "cd /home/s3v3n/command-hub && docker compose -p command-hub up -d companion-sandbox (needs COMPANION_SANDBOX_TOKEN in .env.local)" } }
  }
  return { ok: false, detail: `unknown installer ${a.installer}` }
}

export type AddinAction = "install" | "uninstall" | "enable" | "disable"

/** One-click: install pulls in requirements and runs each installer step; uninstall refuses while dependents are on. */
export async function setAddin(id: string, action: AddinAction) {
  const s = readState()
  const ids = id === COMPANION_BUNDLE_ID ? COMPANION_ADDINS.map((a) => a.id) : [id]
  for (const x of ids) if (!BY_ID.has(x)) return { ok: false, error: `unknown add-in '${x}'`, state: s }
  const changed: Array<{ id: string; installer?: { ok: boolean; detail: unknown } }> = []
  if (action === "install" || action === "enable") {
    for (const x of [...new Set(ids.flatMap((i) => installOrder(i)))]) {
      const inst = action === "install" ? await runInstaller(x) : undefined
      s[x] = { installed: true, enabled: true, installedAt: s[x]?.installedAt ?? new Date().toISOString(), lastInstall: inst }
      changed.push({ id: x, installer: inst })
    }
  } else {
    for (const x of ids) {
      const deps = COMPANION_ADDINS.filter((a) => a.requires.includes(x) && !ids.includes(a.id) && s[a.id]?.enabled).map((a) => a.id)
      if (deps.length) return { ok: false, error: "required_by_enabled_addins", blockedBy: deps, state: s }
      s[x] = action === "uninstall" ? { installed: false, enabled: false } : { ...s[x], enabled: false }
      changed.push({ id: x })
    }
  }
  writeState(s)
  return { ok: changed.every((c) => c.installer?.ok !== false), changed, state: s }
}

export function addinsSummary() {
  const s = readState()
  return { bundle: COMPANION_BUNDLE_ID, addins: COMPANION_ADDINS.map((a) => ({ ...a, state: s[a.id] })) }
}
