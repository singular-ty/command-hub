// @ts-nocheck — plain ESM (also run by node scripts); covered by vitest
/**
 * Companion AI — PII scrubber (plain ESM so the hub runtime, CLI scripts and tests share one implementation).
 *
 * Two layers:
 *  1. Generic patterns (always on): emails, phone numbers, credentials/keys/tokens, PEM blocks, JWTs,
 *     crypto wallet addresses, user-home paths (/home/<user>/, C:\Users\<user>\), street addresses.
 *  2. Named denylist (operator identifiers: legal name, family, contacts, handles, machine usernames) loaded from a
 *     LOCAL file that is never committed: COMPANION_PII_DENYLIST or local-data/companion/pii-denylist.json
 *     ({ "terms": ["..."] }, chmod 600). Without it, corpus builds refuse to run (fail closed).
 *
 * Reports carry counts per category and per denylist INDEX only — never the identifier text.
 * Hub-native design (Singular/ty Command Hub); implemented with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"

/** @typedef {{ id: string, re: RegExp, token: string }} Pattern */

/** @type {Pattern[]} */
export const GENERIC_PATTERNS = [
  { id: "pem_private_key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, token: "[REDACTED:key]" },
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, token: "[REDACTED:token]" },
  { id: "api_key_prefixed", re: /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|hf_[A-Za-z0-9]{20,}|rpa_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,})\b/g, token: "[REDACTED:key]" },
  { id: "secret_assignment", re: /\b([A-Z0-9_]*(?:API[_-]?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE[_-]?KEY|ACCESS[_-]?KEY)[A-Z0-9_]*)\s*[:=]\s*["']?(?!\[REDACTED)(?!<)(?!\$\{)(?!\{)(?!your)(?!xxx)(?!changeme)[^\s"'`]{8,}["']?/gi, token: "$1=[REDACTED:secret]" },
  { id: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, token: "[REDACTED:email]" },
  { id: "phone", re: /(?<![\w.])(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.])|(?<![\w])\+\d{1,3}[ .-]?\d{2,4}[ .-]?\d{3,4}[ .-]?\d{3,4}(?![\w])/g, token: "[REDACTED:phone]" },
  { id: "monero_address", re: /\b[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93}\b/g, token: "[REDACTED:wallet]" },
  { id: "btc_address", re: /\b(?:bc1[ac-hj-np-z02-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/g, token: "[REDACTED:wallet]" },
  { id: "home_path", re: /(\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+)(?!\[REDACTED)[A-Za-z0-9._ -]{1,40}?(?=[\\/])/g, token: "$1[REDACTED:user]" },
  { id: "street_address", re: /\b\d{2,6}\s+(?:[NSEW]\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Circle)\b\.?(?:,?\s+(?:Apt|Unit|Suite|#)\s*\w+)?/g, token: "[REDACTED:address]" },
]

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Normalise a denylist term into a tolerant regex: whitespace/dot/underscore variants, optional possessive. */
export function termRegex(term) {
  const parts = String(term).trim().split(/[\s._-]+/).filter(Boolean).map(escapeRe)
  if (!parts.length) return null
  const body = parts.join("[\\s._-]*")
  return new RegExp(`(?<![A-Za-z0-9])${body}(?:'s)?(?![A-Za-z0-9])`, "gi")
}

/**
 * @param {{ terms?: string[] }} [opts]
 * @returns {{ terms: string[], compiled: Array<{ idx: number, re: RegExp }> }}
 */
export function compileDenylist(opts = {}) {
  const terms = [...new Set((opts.terms ?? []).map((t) => String(t).trim()).filter((t) => t.length >= 2))]
  // longest first so "First Last" is consumed before "First"
  const ordered = terms.map((t, i) => ({ t, i })).sort((a, b) => b.t.length - a.t.length)
  const compiled = []
  for (const { t, i } of ordered) {
    const re = termRegex(t)
    if (re) compiled.push({ idx: i, re })
  }
  return { terms, compiled }
}

export function denylistPath(env = process.env, cwd = process.cwd()) {
  return env.COMPANION_PII_DENYLIST?.trim() || path.join(cwd, "local-data", "companion", "pii-denylist.json")
}

/** Load the local denylist. Returns null when missing (callers fail closed). */
export function loadDenylist(env = process.env, cwd = process.cwd()) {
  const p = denylistPath(env, cwd)
  try {
    const j = JSON.parse(fs.readFileSync(p, "utf8"))
    const terms = Array.isArray(j) ? j : Array.isArray(j?.terms) ? j.terms : []
    return { path: p, terms: terms.map(String) }
  } catch {
    return null
  }
}

/** @typedef {{ generic: Record<string, number>, denylist: Record<string, number>, total: number }} ScrubCounts */

export function emptyCounts() {
  return /** @type {ScrubCounts} */ ({ generic: {}, denylist: {}, total: 0 })
}

/**
 * Scrub one text. Mutates `counts` (category counts + denylist index counts; never the identifier itself).
 * @param {string} text
 * @param {ReturnType<typeof compileDenylist>} deny
 * @param {ScrubCounts} [counts]
 */
export function scrubText(text, deny, counts = emptyCounts()) {
  let out = String(text ?? "")
  for (const p of GENERIC_PATTERNS) {
    out = out.replace(p.re, (...m) => {
      counts.generic[p.id] = (counts.generic[p.id] ?? 0) + 1
      counts.total++
      return p.token.includes("$1") ? p.token.replace("$1", m[1] ?? "") : p.token
    })
  }
  for (const { idx, re } of deny.compiled) {
    out = out.replace(re, () => {
      const k = `term#${idx}`
      counts.denylist[k] = (counts.denylist[k] ?? 0) + 1
      counts.total++
      return "[REDACTED:identifier]"
    })
  }
  return out
}

/**
 * Find survivors (for the redaction gate). Returns per-category counts and sample offsets (no identifier text).
 * @param {string} text
 * @param {ReturnType<typeof compileDenylist>} deny
 */
export function findSurvivors(text, deny) {
  /** @type {Record<string, number>} */
  const hits = {}
  const s = String(text ?? "")
  for (const p of GENERIC_PATTERNS) {
    if (p.id === "street_address" || p.id === "home_path") continue // heuristic patterns: scrubbed, not gated
    const re = new RegExp(p.re.source, p.re.flags)
    const n = (s.match(re) || []).filter((m) => !m.includes("[REDACTED")).length
    if (n) hits[p.id] = (hits[p.id] ?? 0) + n
  }
  for (const { idx, re } of deny.compiled) {
    const r = new RegExp(re.source, re.flags)
    const n = (s.match(r) || []).length
    if (n) hits[`term#${idx}`] = (hits[`term#${idx}`] ?? 0) + n
  }
  return hits
}
