/**
 * AXIOS kernel docs for the hub: read the verbatim kernel, verify its body hash against AXIOS_KERNEL.sha256,
 * and index its sections (§0–§42). Read-only.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"
import { KERNEL_DOCS, type KernelDocId } from "./catalog"
import { repoRoot } from "./runner"

export const KERNEL_MARKER = "<!-- BEGIN VERBATIM KERNEL -->"

export function kernelIntegrity(md: string, expected: string | null) {
  const idx = md.indexOf(KERNEL_MARKER)
  if (idx < 0) return { ok: false, sha256: null as string | null, expected, reason: "marker missing" }
  const nl = md.indexOf("\n", idx)
  const body = md.slice(nl + 1)
  const sha = crypto.createHash("sha256").update(body, "utf8").digest("hex")
  return { ok: expected ? sha === expected : false, sha256: sha, expected, reason: expected ? (sha === expected ? "match" : "MISMATCH") : "no .sha256 file" }
}

export function kernelSections(md: string): Array<{ n: number; title: string }> {
  const out: Array<{ n: number; title: string }> = []
  for (const m of md.matchAll(/^# (\d+)\. (.+)$/gm)) out.push({ n: Number(m[1]), title: m[2].trim() })
  return out
}

export function readKernelDoc(id: KernelDocId): { id: KernelDocId; title: string; file: string; present: boolean; text: string } {
  const doc = KERNEL_DOCS.find((d) => d.id === id)!
  const p = path.join(repoRoot(), doc.file)
  const present = fs.existsSync(p)
  return { id, title: doc.title, file: doc.file, present, text: present ? fs.readFileSync(p, "utf8") : "" }
}

export function kernelStatus() {
  const k = readKernelDoc("kernel")
  const shaFile = path.join(repoRoot(), "docs/truth-lens/AXIOS_KERNEL.sha256")
  const expected = fs.existsSync(shaFile) ? fs.readFileSync(shaFile, "utf8").trim().split(/\s+/)[0] : null
  return {
    present: k.present,
    integrity: k.present ? kernelIntegrity(k.text, expected) : { ok: false, sha256: null, expected, reason: "kernel file missing" },
    sections: k.present ? kernelSections(k.text) : [],
    docs: KERNEL_DOCS.map((d) => ({ ...d, present: fs.existsSync(path.join(repoRoot(), d.file)) })),
  }
}
