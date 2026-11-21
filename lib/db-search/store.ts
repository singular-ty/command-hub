/**
 * Local JSON document store for the DB Search Suite.
 * Files live under local-data/db-search/json/ (gitignored). Never invents docs.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import crypto from "crypto"
import fs from "fs"
import path from "path"
import {
  DEFAULT_MAX_BYTES_PER_DOC,
  DEFAULT_MAX_DOCS,
  type JsonDocMeta,
} from "./types"

const STORE_DIR = path.join(process.cwd(), "local-data", "db-search", "json")
const INDEX_FILE = path.join(STORE_DIR, "_index.json")

function ensureStore(): void {
  fs.mkdirSync(STORE_DIR, { recursive: true, mode: 0o700 })
}

function readIndex(): JsonDocMeta[] {
  ensureStore()
  if (!fs.existsSync(INDEX_FILE)) return []
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8")) as JsonDocMeta[]
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function writeIndex(docs: JsonDocMeta[]): void {
  ensureStore()
  fs.writeFileSync(INDEX_FILE, JSON.stringify(docs, null, 2) + "\n", { mode: 0o600 })
}

function safeId(): string {
  return crypto.randomUUID()
}

function sanitizeName(name: string): string {
  const base = path.basename(name || "document.json").replace(/[^\w.\-]+/g, "_")
  return base.slice(0, 120) || "document.json"
}

export function jsonStoreDir(): string {
  ensureStore()
  return STORE_DIR
}

export function listJsonDocs(): JsonDocMeta[] {
  const idx = readIndex()
  // Drop index entries whose files vanished.
  const live = idx.filter((d) => fs.existsSync(path.join(STORE_DIR, `${d.id}.json`)))
  if (live.length !== idx.length) writeIndex(live)
  return live
}

export function getJsonDoc(id: string): { meta: JsonDocMeta; data: unknown } | null {
  const meta = listJsonDocs().find((d) => d.id === id)
  if (!meta) return null
  const abs = path.join(STORE_DIR, `${id}.json`)
  if (!fs.existsSync(abs)) return null
  const data = JSON.parse(fs.readFileSync(abs, "utf8")) as unknown
  return { meta, data }
}

export function putJsonDoc(input: {
  name: string
  raw: string | Buffer
}): { ok: true; meta: JsonDocMeta } | { ok: false; error: string } {
  const maxDocs = Number(process.env.DB_SEARCH_MAX_DOCS || DEFAULT_MAX_DOCS)
  const maxBytes = Number(process.env.DB_SEARCH_MAX_BYTES || DEFAULT_MAX_BYTES_PER_DOC)
  const buf = typeof input.raw === "string" ? Buffer.from(input.raw, "utf8") : input.raw
  if (buf.byteLength === 0) return { ok: false, error: "empty_document" }
  if (buf.byteLength > maxBytes) return { ok: false, error: "document_too_large" }

  let parsed: unknown
  try {
    parsed = JSON.parse(buf.toString("utf8"))
  } catch (e) {
    return { ok: false, error: `invalid_json: ${(e as Error).message}` }
  }

  const docs = listJsonDocs()
  if (docs.length >= maxDocs) return { ok: false, error: "doc_limit_reached" }

  ensureStore()
  const id = safeId()
  const meta: JsonDocMeta = {
    id,
    name: sanitizeName(input.name),
    bytes: buf.byteLength,
    uploadedAt: new Date().toISOString(),
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
  }
  fs.writeFileSync(path.join(STORE_DIR, `${id}.json`), JSON.stringify(parsed), { mode: 0o600 })
  docs.push(meta)
  writeIndex(docs)
  return { ok: true, meta }
}

export function deleteJsonDoc(id: string): boolean {
  const docs = listJsonDocs()
  const next = docs.filter((d) => d.id !== id)
  if (next.length === docs.length) return false
  const abs = path.join(STORE_DIR, `${id}.json`)
  if (fs.existsSync(abs)) fs.unlinkSync(abs)
  writeIndex(next)
  return true
}
