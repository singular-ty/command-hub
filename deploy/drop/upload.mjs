#!/usr/bin/env node
/**
 * CI-only: upload one signed drop release to the BLACK AURORA drop site.
 * Gets a presigned, pathname-scoped PUT per file from the drop site (Bearer DROP_UPLOAD_TOKEN),
 * uploads straight to the private Vercel Blob store, then asks the site to finalize; the site
 * re-hashes every file server-side and refuses on any sha256 mismatch.
 *
 * env: DROP_URL, DROP_UPLOAD_TOKEN, RELEASE_ID, RELEASE_DIR, plus GITHUB_* from Actions.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { uploadPresigned } from "@vercel/blob/client"

const need = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`missing env ${k}`)
  return v
}
const DROP_URL = need("DROP_URL").replace(/\/$/, "")
const TOKEN = need("DROP_UPLOAD_TOKEN")
const RELEASE_ID = need("RELEASE_ID")
const DIR = need("RELEASE_DIR")

const kindOf = (n) =>
  n.endsWith(".bundle") ? "bundle" : n.endsWith(".tar.gz") ? "tarball" : n === "install.sh" ? "installer" : n === "SHA256SUMS" ? "checksums" : n.endsWith(".sigstore.json") ? "signature" : n === "release.json" ? "manifest" : "other"

const files = readdirSync(DIR).filter((n) => statSync(join(DIR, n)).isFile()).sort()
const out = []
for (const name of files) {
  const buf = readFileSync(join(DIR, name))
  const sha256 = createHash("sha256").update(buf).digest("hex")
  const pathname = `releases/${RELEASE_ID}/${name}`
  const t0 = Date.now()
  const res = await uploadPresigned(pathname, new Blob([buf]), {
    access: "private",
    handleUploadUrl: `${DROP_URL}/api/admin/release/upload`,
    headers: { Authorization: `Bearer ${TOKEN}` },
    contentType: name.endsWith(".json") ? "application/json" : name.endsWith(".sh") || name === "SHA256SUMS" ? "text/plain" : "application/octet-stream",
    multipart: buf.length > 64 * 1024 * 1024,
  })
  console.log(`uploaded ${res.pathname} ${buf.length} bytes sha256=${sha256} in ${Date.now() - t0}ms`)
  out.push({ name, pathname, size: buf.length, sha256, kind: kindOf(name) })
}

const server = process.env.GITHUB_SERVER_URL || "https://github.com"
const manifest = {
  releaseId: RELEASE_ID,
  repo: need("GITHUB_REPOSITORY"),
  ref: need("GITHUB_REF"),
  commit: need("GITHUB_SHA"),
  runId: need("GITHUB_RUN_ID"),
  runUrl: `${server}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
  signer: { identity: `${server}/${need("GITHUB_WORKFLOW_REF")}`, issuer: "https://token.actions.githubusercontent.com" },
  files: out,
}
const r = await fetch(`${DROP_URL}/api/admin/release`, {
  method: "POST",
  headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify(manifest),
})
const body = await r.json().catch(() => ({}))
if (!r.ok || !body.ok) {
  console.error("finalize failed", r.status, JSON.stringify(body))
  process.exit(1)
}
console.log(`published release ${body.release.releaseId} (${body.release.files.length} files) as latest`)
