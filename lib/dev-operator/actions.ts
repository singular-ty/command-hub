/**
 * Safe Dev Operator actions — stubs / proposals only. No silent core overwrites.
 *
 * Security (N2 / F9 residual, 2026-11-27):
 *  - module ids are allow-listed slugs AND the resolved directory must sit directly under modules/
 *  - a stub is written DISABLED and is never pushed into the bay registry as enabled; enabling
 *    only happens through the signed index (gatedSetInstallState)
 *  - under SECURE_MODE a stub is refused unless its id is present + valid in the VERIFIED index
 */

import fs from "fs"
import path from "path"
import { isModuleManifest, type ModuleManifest } from "@/lib/modules/types"
import { gatedSetInstallState, loadRegistryIndex, type LoadedIndex } from "@/lib/modules/registry-index"
import { isSecureMode } from "@/lib/security/api-auth"
import { resolveContained, validateModuleId } from "@/lib/security/module-id"

const modulesRoot = () => path.join(process.cwd(), "modules")
const proposalsDir = () => path.join(process.cwd(), "modules", "proposals")
const docProposalsDir = () => path.join(process.cwd(), "docs", "proposals")

export type StubResult =
  | { ok: true; path: string; signed: boolean; enabled: boolean; nextSteps: string[] }
  | { ok: false; error: string; status?: number }

export async function createModuleStub(
  manifest: ModuleManifest,
  opts: { loader?: () => Promise<LoadedIndex> } = {},
): Promise<StubResult> {
  if (!isModuleManifest(manifest)) return { ok: false, error: "invalid manifest" }
  const idCheck = validateModuleId(manifest.id)
  if (!idCheck.ok) return { ok: false, error: idCheck.error }
  if (/(exploit|malware|pwn|ransomware|keylog)/i.test(manifest.id + manifest.name)) {
    return { ok: false, error: "rejected exploit-flavored id" }
  }
  const dir = resolveContained(modulesRoot(), idCheck.id)
  if (!dir) return { ok: false, error: "module_path_escapes_root" }

  // Is this id in the VERIFIED signed index?
  const loaded = await (opts.loader ?? loadRegistryIndex)()
  const entry = loaded.ok && loaded.signature?.verified === true
    ? loaded.index?.modules.find((m) => m.id === idCheck.id && m.valid !== false)
    : undefined
  const signed = Boolean(entry)
  if (isSecureMode() && !signed) {
    return { ok: false, error: "secure_mode_requires_signed_module", status: 403 }
  }

  // Refuse to follow a pre-planted symlink out of modules/.
  if (fs.existsSync(dir)) {
    const st = fs.lstatSync(dir)
    if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, error: "module_path_not_plain_dir" }
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 })
  const real = fs.realpathSync(dir)
  if (path.dirname(real) !== fs.realpathSync(modulesRoot())) return { ok: false, error: "module_path_escapes_root" }

  const dest = path.join(real, "module.json")
  // Written DISABLED; the bay only turns it on via the signed index gate.
  const body: ModuleManifest = { ...manifest, id: idCheck.id, lattice_sync: false, enabled: false }
  fs.writeFileSync(dest, JSON.stringify(body, null, 2) + "\n", { mode: 0o644 })

  let enabled = false
  if (signed) {
    const r = await gatedSetInstallState(idCheck.id, "install", opts.loader ? { loader: opts.loader } : {})
    enabled = r.ok
  }
  const rel = path.relative(process.cwd(), dest)
  const nextSteps = signed
    ? [`Installed through the verified signed index (${idCheck.id}).`]
    : [
        `Add ${idCheck.id} to public/registry/modules.json and re-sign: node scripts/sign-registry.mjs`,
        `Verify: node scripts/verify-registry.mjs ${rel}`,
        `Enable via /marketplace once VERIFIED. The stub stays disabled until then.`,
      ]
  return { ok: true, path: dest, signed, enabled, nextSteps }
}

export function writePatchProposal(title: string, markdown: string): { ok: true; path: string } | { ok: false; error: string } {
  const t = (title || "proposal").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "proposal"
  const safeTitle = String(title || "proposal").replace(/[\r\n]+/g, " ").slice(0, 200)
  fs.mkdirSync(proposalsDir(), { recursive: true })
  fs.mkdirSync(docProposalsDir(), { recursive: true })
  const fname = `proposal-${new Date().toISOString().slice(0, 10)}-${t}.md`
  const dest = resolveContained(proposalsDir(), fname)
  const docDest = resolveContained(docProposalsDir(), fname)
  if (!dest || !docDest) return { ok: false, error: "proposal_path_escapes_root" }
  const header = `---\nlattice_sync: false\nhold: HOLD_VYRNA_UNSYNC\nsource: dev-operator\n---\n\n# ${safeTitle}\n\n> Proposal only — do not silently overwrite Ghostlight/Signalframe core.\n\n`
  fs.writeFileSync(dest, header + (markdown || "").slice(0, 100000), { mode: 0o644 })
  fs.writeFileSync(docDest, `See \`${path.relative(process.cwd(), dest)}\`.\n\n${(markdown || "").slice(0, 2000)}\n`, { mode: 0o644 })
  return { ok: true, path: dest }
}
