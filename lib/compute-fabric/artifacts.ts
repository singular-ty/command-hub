/**
 * Artifact provenance records.
 *
 * Every stored artifact has a source node, optional model, timestamp, and
 * SHA-256 of the bytes as stored. Jobs pass artifact IDs, not raw payloads.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, randomUUID } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { appendJsonl, artifactDir, artifactIndexPath, ensureDir, readJsonl } from "./store"
import type { ArtifactRecord } from "./types"

export interface ArtifactInput {
  content: string | Uint8Array
  mime: string
  sourceNodeId: string
  model?: string | null
  label?: string
  id?: string
  createdAt?: number
}

export function sha256Bytes(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex")
}

export function toBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === "string" ? Buffer.from(content, "utf8") : content
}

export function recordArtifact(input: ArtifactInput, env?: Record<string, string | undefined>): ArtifactRecord {
  const bytes = toBytes(input.content)
  const id = input.id?.trim() || randomUUID()
  const createdAt = input.createdAt ?? Date.now()
  const dir = artifactDir(env)
  ensureDir(dir)
  const storagePath = path.join(dir, id)
  writeFileSync(storagePath, bytes)
  const record: ArtifactRecord = {
    id,
    sha256: sha256Bytes(bytes),
    mime: input.mime || "application/octet-stream",
    size: bytes.byteLength,
    createdAt,
    sourceNodeId: input.sourceNodeId,
    model: input.model ?? null,
    storagePath,
    label: input.label,
  }
  appendJsonl(artifactIndexPath(env), record)
  return record
}

export function listArtifacts(limit = 100, env?: Record<string, string | undefined>): ArtifactRecord[] {
  const all = readJsonl<ArtifactRecord>(artifactIndexPath(env))
  if (limit <= 0) return all
  return all.slice(-limit)
}

export function getArtifact(id: string, env?: Record<string, string | undefined>): ArtifactRecord | undefined {
  return readJsonl<ArtifactRecord>(artifactIndexPath(env)).find((a) => a.id === id)
}

export function readArtifactBytes(id: string, env?: Record<string, string | undefined>): Buffer | null {
  const rec = getArtifact(id, env)
  if (!rec) return null
  if (!existsSync(rec.storagePath)) return null
  return readFileSync(rec.storagePath)
}
