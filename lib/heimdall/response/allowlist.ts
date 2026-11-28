/**
 * Persistent operator allowlist (sensor architecture §6.9.1, Q15). Tier A never touches a
 * matching target, even outside engagement mode. Tier B is never skipped for it.
 *  - change control: Commander token act=heimdall.allowlist_add|update|remove, tgt=entry id,
 *    ref=sha256(canonical entry) (null for remove)
 *  - integrity pin: file is HMAC-signed (audit key); a pin mismatch raises
 *    allowlist_pin_mismatch and falls back to the last known-good signed snapshot (never to a
 *    fatter unsigned list)
 *  - binary entries match canonical path + SHA-256; a changed hash invalidates the entry
 *    (allowlist_binary_replaced); directory entries match after canonicalization and refuse
 *    symlink escapes (allowlist_path_escape); name-only never matches
 */
import fs from "fs"
import path from "path"
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { canonical, readJson, sha256Hex, signPayload, verifyPayload, writeJson } from "./store"

export interface AllowlistEntry {
  id: string
  kind: "binary" | "directory" | "signer"
  path?: string
  sha256?: string
  thumbprint?: string
  note?: string
}
interface SignedList {
  rev: number
  entries: AllowlistEntry[]
  invalidated: Record<string, string>
  updated_at: string
  sig: string
}

const FILE = "operator-allowlist.json"
const LKG = "operator-allowlist.lkg.json"
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/

export type AllowlistAlert = { alert: "allowlist_pin_mismatch" | "allowlist_binary_replaced" | "allowlist_path_escape"; detail: string }

const isWin = (p: string) => /^[A-Za-z]:[\\/]/.test(p)
export function canonicalPath(p: string): string {
  if (isWin(p)) return path.win32.normalize(p).toLowerCase().replace(/[\\]+$/, "")
  return path.posix.normalize(p).replace(/\/+$/, "") || "/"
}

const BROAD = [/^\/$/, /^\/(home|root|tmp|usr|var|etc|opt|mnt|media|srv)$/, /^\/home\/[^/]+$/, /^[a-z]:$/, /^[a-z]:\\users(\\[^\\]+)?$/, /\\downloads$|\/downloads$/i, /\\windows(\\system32)?$/, /\\program files( \(x86\))?$/]

export function validateEntry(e: unknown): { ok: true; entry: AllowlistEntry } | { ok: false; error: string } {
  if (!e || typeof e !== "object" || Array.isArray(e)) return { ok: false, error: "bad_entry" }
  const o = e as Record<string, unknown>
  for (const k of Object.keys(o)) if (!["id", "kind", "path", "sha256", "thumbprint", "note"].includes(k)) return { ok: false, error: `unknown_field:${k}` }
  if (typeof o.id !== "string" || !ID_RE.test(o.id)) return { ok: false, error: "bad_id" }
  if (o.note !== undefined && (typeof o.note !== "string" || o.note.length > 200)) return { ok: false, error: "bad_note" }
  if (o.kind === "binary" || o.kind === "directory") {
    if (typeof o.path !== "string" || !(o.path.startsWith("/") || isWin(o.path)) || o.path.length > 1024 || o.path.includes("\0")) return { ok: false, error: "path_must_be_absolute" }
    const c = canonicalPath(o.path)
    if (o.kind === "binary" && !(typeof o.sha256 === "string" && /^[0-9a-f]{64}$/i.test(o.sha256))) return { ok: false, error: "binary_requires_sha256" }
    if (o.kind === "directory" && BROAD.some((r) => r.test(c))) return { ok: false, error: "directory_too_broad" }
    return { ok: true, entry: { id: o.id, kind: o.kind, path: c, ...(o.sha256 ? { sha256: String(o.sha256).toLowerCase() } : {}), ...(o.note ? { note: o.note as string } : {}) } }
  }
  if (o.kind === "signer") {
    if (!(typeof o.thumbprint === "string" && /^[0-9a-f]{40}([0-9a-f]{24})?$/i.test(o.thumbprint))) return { ok: false, error: "bad_thumbprint" }
    return { ok: true, entry: { id: o.id, kind: "signer", thumbprint: o.thumbprint.toLowerCase(), ...(o.note ? { note: o.note as string } : {}) } }
  }
  return { ok: false, error: "bad_kind" }
}

const body = (l: Omit<SignedList, "sig">) => ({ rev: l.rev, entries: l.entries, invalidated: l.invalidated, updated_at: l.updated_at })

function save(l: Omit<SignedList, "sig">): SignedList {
  const signed = { ...body(l), sig: signPayload(body(l)) }
  writeJson(FILE, signed)
  writeJson(LKG, signed)
  return signed
}

/** Load the pinned list. Returns the list in force plus any pin alert. */
export function loadAllowlist(): { list: SignedList; alerts: AllowlistAlert[] } {
  const empty: SignedList = { rev: 0, entries: [], invalidated: {}, updated_at: "", sig: "" }
  const cur = readJson<SignedList>(FILE)
  if (!cur) return { list: empty, alerts: [] }
  if (verifyPayload(body(cur), cur.sig)) return { list: { ...cur, invalidated: cur.invalidated ?? {} }, alerts: [] }
  const lkg = readJson<SignedList>(LKG)
  const alerts: AllowlistAlert[] = [{ alert: "allowlist_pin_mismatch", detail: "operator allowlist signature invalid; using last known-good snapshot" }]
  if (lkg && verifyPayload(body(lkg), lkg.sig)) return { list: lkg, alerts }
  return { list: empty, alerts }
}

export function allowlistPin(): string {
  const { list } = loadAllowlist()
  return sha256Hex(canonical(body(list)))
}

export function changeAllowlist(
  op: "add" | "update" | "remove",
  input: unknown,
  commanderToken: string | null | undefined,
  now = Date.now(),
): { ok: true; rev: number; pin: string } | { ok: false; status: number; error: string } {
  const { list, alerts } = loadAllowlist()
  if (alerts.length) return { ok: false, status: 409, error: "allowlist_pin_mismatch_resolve_first" }
  let entry: AllowlistEntry | null = null
  let id: string
  if (op === "remove") {
    id = typeof (input as any)?.id === "string" ? (input as any).id : ""
    if (!ID_RE.test(id)) return { ok: false, status: 400, error: "bad_id" }
  } else {
    const v = validateEntry(input)
    if (!v.ok) return { ok: false, status: 400, error: v.error }
    entry = v.entry
    id = entry.id
  }
  const exists = list.entries.some((e) => e.id === id)
  if (op === "add" && exists) return { ok: false, status: 409, error: "entry_exists" }
  if (op !== "add" && !exists) return { ok: false, status: 404, error: "entry_not_found" }
  const t = verifyCommanderToken(commanderToken, { action: `heimdall.allowlist_${op}`, target: id, ref: entry ? sha256Hex(canonical(entry)) : null }, now)
  if (!t.ok) return { ok: false, status: 403, error: `commander_token_${t.error}` }
  const entries = list.entries.filter((e) => e.id !== id)
  if (entry) entries.push(entry)
  const invalidated = { ...list.invalidated }
  delete invalidated[id] // an update re-approves a replaced binary
  const saved = save({ rev: list.rev + 1, entries, invalidated, updated_at: new Date(now).toISOString() })
  return { ok: true, rev: saved.rev, pin: sha256Hex(canonical(body(saved))) }
}

function invalidate(id: string, reason: string): void {
  const { list, alerts } = loadAllowlist()
  if (alerts.length) return
  save({ ...list, invalidated: { ...list.invalidated, [id]: reason } })
}

function fileSha(p: string): string | null {
  try {
    return sha256Hex(fs.readFileSync(p))
  } catch {
    return null
  }
}

export interface Subject {
  path?: string
  sha256?: string
  signer?: string
}

/** Match a subject (image/file) against the pinned allowlist, fail closed. */
export function matchAllowlist(s: Subject): { match: AllowlistEntry | null; alerts: AllowlistAlert[] } {
  const { list, alerts } = loadAllowlist()
  const out = [...alerts]
  if (!s.path && !s.signer) return { match: null, alerts: out }
  const cp = s.path ? canonicalPath(s.path) : ""
  for (const e of list.entries) {
    if (list.invalidated[e.id]) continue
    if (e.kind === "signer" && s.signer && s.signer.toLowerCase() === e.thumbprint) return { match: e, alerts: out }
    if (!cp || !e.path) continue
    if (e.kind === "binary" && cp === e.path) {
      const local = isWin(cp) ? null : fileSha(cp)
      const observed = local ?? s.sha256?.toLowerCase() ?? null
      if (observed && observed === e.sha256) {
        if (!isWin(cp)) {
          try {
            if (fs.lstatSync(cp).isSymbolicLink()) {
              out.push({ alert: "allowlist_path_escape", detail: `${e.id}: binary path is a symlink` })
              continue
            }
          } catch {
            /* not on this host */
          }
        }
        return { match: e, alerts: out }
      }
      if (observed) {
        invalidate(e.id, `hash_changed:${observed}`)
        out.push({ alert: "allowlist_binary_replaced", detail: `${e.id}: hash ${observed} != pinned` })
      }
      continue
    }
    if (e.kind === "directory") {
      const root = e.path
      const sep = isWin(root) ? "\\" : "/"
      if (!(cp + sep).startsWith(root + sep) || cp === root) continue
      if (!isWin(cp) && fs.existsSync(cp)) {
        let real = "", realRoot = ""
        try {
          real = fs.realpathSync(cp)
          realRoot = fs.realpathSync(root)
        } catch {
          continue
        }
        if (!(real + "/").startsWith(realRoot + "/")) {
          out.push({ alert: "allowlist_path_escape", detail: `${e.id}: ${cp} resolves outside ${root}` })
          continue
        }
      }
      return { match: e, alerts: out }
    }
  }
  return { match: null, alerts: out }
}
