/**
 * WhisperMesh inter-AI envelope (t1350u §11) — sealed with SHA-256 over a canonical JSON form.
 *
 * The digest covers every field except integrity.digest itself (keys sorted recursively), so any change to
 * routing, permissions, task, payload, or refs breaks verify(). Integrity only — this is not encryption or
 * authentication; transport auth stays with SignalFrame/RelayDaemon + the hub token.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"

export type Classification = "local-only" | "remote-ok" | "private"
export interface WhisperMeshEnvelope {
  protocol: "whispermesh"
  version: "0.1"
  message_id: string
  trace_id: string
  hop: number
  source: string
  destination: string
  classification: Classification
  task: string
  context_refs: string[]
  permissions: { filesystem: "none" | "read-only" | "approval"; network: boolean }
  payload: { kind: "text" | "json"; body: string }
  meta?: Record<string, string | number | boolean | null>
  created_at: string
  parent_digest: string | null
  integrity: { algorithm: "sha256"; digest: string | null }
}

export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`
}

export function digestOf(env: WhisperMeshEnvelope): string {
  const { integrity, ...rest } = env
  return crypto.createHash("sha256").update(canonicalJson({ ...rest, integrity: { algorithm: integrity.algorithm } })).digest("hex")
}

export function sealEnvelope(input: Omit<WhisperMeshEnvelope, "protocol" | "version" | "message_id" | "created_at" | "integrity" | "context_refs" | "permissions" | "hop" | "parent_digest"> & Partial<Pick<WhisperMeshEnvelope, "message_id" | "created_at" | "context_refs" | "permissions" | "hop" | "parent_digest">>): WhisperMeshEnvelope {
  const env: WhisperMeshEnvelope = {
    protocol: "whispermesh",
    version: "0.1",
    message_id: input.message_id ?? `wm_${crypto.randomBytes(8).toString("hex")}`,
    trace_id: input.trace_id,
    hop: input.hop ?? 0,
    source: input.source,
    destination: input.destination,
    classification: input.classification,
    task: input.task,
    context_refs: input.context_refs ?? [],
    permissions: input.permissions ?? { filesystem: "none", network: false },
    payload: input.payload,
    ...(input.meta ? { meta: input.meta } : {}),
    created_at: input.created_at ?? new Date().toISOString(),
    parent_digest: input.parent_digest ?? null,
    integrity: { algorithm: "sha256", digest: null },
  }
  env.integrity.digest = digestOf(env)
  return env
}

export function verifyEnvelope(env: unknown): { ok: boolean; reason: string } {
  const e = env as WhisperMeshEnvelope
  if (!e || e.protocol !== "whispermesh" || e.version !== "0.1") return { ok: false, reason: "not a whispermesh 0.1 envelope" }
  if (!e.integrity || e.integrity.algorithm !== "sha256" || typeof e.integrity.digest !== "string") return { ok: false, reason: "missing sha256 digest" }
  const want = digestOf(e)
  return want === e.integrity.digest ? { ok: true, reason: "digest matches" } : { ok: false, reason: "digest mismatch (envelope modified after sealing)" }
}

/** A chain is valid when every envelope verifies and each parent_digest equals the previous envelope's digest. */
export function verifyChain(envs: WhisperMeshEnvelope[]): { ok: boolean; brokenAt: number | null; reason: string } {
  let prev: string | null = null
  for (let i = 0; i < envs.length; i++) {
    const v = verifyEnvelope(envs[i])
    if (!v.ok) return { ok: false, brokenAt: i, reason: v.reason }
    if (i > 0 && envs[i].parent_digest !== prev) return { ok: false, brokenAt: i, reason: "parent_digest does not match previous hop" }
    prev = envs[i].integrity.digest
  }
  return { ok: true, brokenAt: null, reason: `${envs.length} hops verified` }
}
