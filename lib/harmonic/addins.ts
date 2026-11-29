/**
 * Harmonic Resonance brain as modular hub add-ins (marketplace + one-click install).
 *
 * Each add-in is a PluginManifest (lib/modules/plugin-sdk) plus: the files it ships, the add-ins it requires,
 * and the /api/harmonic actions it owns. The add-ins are CORE code already compiled into this hub image, so
 * install/enable here is a local runtime switch (no code is fetched or executed). Publishing to another hub uses
 * scripts/harmonic-addins-pack.mjs (sha256 pack + index, operator-signed with scripts/sign-registry.mjs) and
 * scripts/install-addin.mjs (verify signature + hashes, copy files, rebuild).
 *
 * State: <HARMONIC_DATA_DIR or local-data/harmonic>/addins.json (mode 600). No state file = every add-in enabled except EXPERIMENTAL ones (those default on only when their env flag is 1).
 * Designed by Christian Wilford (s3v3n), AI Architect, Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"
import type { PluginManifest } from "@/lib/modules/plugin-sdk"
import manifest from "./addins.manifest.json"
import { harmonicDataDir } from "./spiral"

export interface HarmonicAddin extends PluginManifest {
  category: "harmonic"
  requires: string[]
  actions: string[]
  files: string[]
  env?: string[]
  experimental?: boolean
  status: "TESTED" | "EXPERIMENTAL"
}

export const HARMONIC_BUNDLE_ID = "harmonic-resonance-brain"

/** Single source of truth shared with scripts/harmonic-addins-pack.mjs. */
export const HARMONIC_ADDINS: HarmonicAddin[] = (manifest.addins as Omit<HarmonicAddin, keyof typeof manifest.defaults>[]).map(
  (a) => ({ ...(manifest.defaults as Pick<HarmonicAddin, keyof typeof manifest.defaults>), ...a }) as HarmonicAddin,
)

export const ADDIN_BY_ID = new Map(HARMONIC_ADDINS.map((a) => [a.id, a]))

/** Which add-in owns a /api/harmonic action (undefined = always allowed). */
export function addinForAction(action: string): HarmonicAddin | undefined {
  return HARMONIC_ADDINS.find((a) => a.actions.includes(action))
}

export type AddinState = Record<string, { installed: boolean; enabled: boolean; installedAt?: string }>

function statePath(): string {
  return path.join(harmonicDataDir(), "addins.json")
}

export function readAddinState(): AddinState {
  try {
    const p = statePath()
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8")) as AddinState
  } catch {
    /* fall through to defaults */
  }
  return {}
}

function writeAddinState(s: AddinState) {
  const p = statePath()
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
  fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 })
}

export function effectiveState(s: AddinState = readAddinState()): AddinState {
  const out: AddinState = {}
  for (const a of HARMONIC_ADDINS) {
    const on = !a.experimental || (a.env ?? []).some((k) => process.env[k] === "1")
    out[a.id] = s[a.id] ?? { installed: on, enabled: on }
  }
  return out
}

export function isAddinEnabled(id: string, s?: AddinState): boolean {
  const e = effectiveState(s)[id]
  return !!e && e.installed && e.enabled
}

/** Dependency-ordered list (requires first) for one id, including itself. */
export function installOrder(id: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const visit = (x: string, stack: string[]) => {
    if (seen.has(x)) return
    if (stack.includes(x)) throw new Error(`dependency cycle at ${x}`)
    const a = ADDIN_BY_ID.get(x)
    if (!a) throw new Error(`unknown add-in ${x}`)
    for (const r of a.requires) visit(r, [...stack, x])
    seen.add(x)
    out.push(x)
  }
  visit(id, [])
  return out
}

export function dependentsOf(id: string): string[] {
  return HARMONIC_ADDINS.filter((a) => a.requires.includes(id)).map((a) => a.id)
}

export type AddinAction = "install" | "uninstall" | "enable" | "disable"

/**
 * One-click: install/enable pulls in requirements; uninstall/disable refuses while an enabled add-in depends on it
 * (pass cascade:true to switch the dependents off too). id may be HARMONIC_BUNDLE_ID for all non-experimental add-ins.
 */
export function setAddin(id: string, action: AddinAction, opts: { cascade?: boolean } = {}): { ok: boolean; changed: string[]; state: AddinState; error?: string; blockedBy?: string[] } {
  const s = effectiveState()
  const now = new Date().toISOString()
  const changed: string[] = []
  const ids = id === HARMONIC_BUNDLE_ID ? HARMONIC_ADDINS.filter((a) => !a.experimental).map((a) => a.id) : [id]
  for (const x of ids) if (!ADDIN_BY_ID.has(x)) return { ok: false, changed, state: s, error: `unknown add-in '${x}'` }
  if (action === "install" || action === "enable") {
    const order = [...new Set(ids.flatMap((x) => installOrder(x)))]
    for (const x of order) {
      const cur = s[x]
      if (cur.installed && cur.enabled) continue
      s[x] = { installed: true, enabled: true, installedAt: cur.installedAt ?? now }
      changed.push(x)
    }
  } else {
    const off = new Set(ids)
    let grew = true
    while (grew) {
      grew = false
      for (const x of [...off]) for (const d of dependentsOf(x)) if (!off.has(d) && isAddinEnabled(d, s)) {
        if (!opts.cascade) return { ok: false, changed, state: s, error: "required_by_enabled_addins", blockedBy: dependentsOf(x).filter((y) => isAddinEnabled(y, s) && !off.has(y)) }
        off.add(d)
        grew = true
      }
    }
    for (const x of off) {
      const cur = s[x]
      s[x] = action === "uninstall" ? { installed: false, enabled: false } : { ...cur, enabled: false }
      changed.push(x)
    }
  }
  writeAddinState(s)
  return { ok: true, changed, state: s }
}

export function addinsSummary() {
  const s = effectiveState()
  return {
    bundle: HARMONIC_BUNDLE_ID,
    note: "Built-in add-ins: install/enable is a local runtime switch; no code is downloaded or executed. Cross-hub publishing uses signed packs (scripts/harmonic-addins-pack.mjs + scripts/install-addin.mjs).",
    addins: HARMONIC_ADDINS.map((a) => ({ ...a, state: s[a.id], dependents: dependentsOf(a.id) })),
  }
}
