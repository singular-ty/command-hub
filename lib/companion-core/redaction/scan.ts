/**
 * Companion Core — personal-data redaction REVIEW pipeline for private archives (ChatGPT/Gemini/Grok exports etc.).
 *
 *   scan   → findings per file (names, emails, phones, street addresses, passwords, keys/tokens, recovery info, cards,
 *            SSNs) with masked excerpts — never the raw value — and an aggregate of candidate names
 *   report → JSON the operator reviews: approve pseudonyms, mark exclusions
 *   apply  → writes REDACTED COPIES to a separate output dir using only operator-approved decisions; originals are
 *            hashed before and after and never modified
 * Nothing here trains a model or feeds the knowledge index on its own. Self-contained (node:* only) so the CLI can run
 * it under plain Node type-stripping.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

export type Category = "email" | "phone" | "address" | "password" | "secret_key" | "private_key" | "recovery" | "card" | "ssn" | "name"
export type Severity = "high" | "medium" | "review"

export interface Finding {
  category: Category
  severity: Severity
  line: number
  /** masked excerpt; the raw value is never stored in a report */
  excerpt: string
  /** stable id of the matched value (sha256 prefix) so decisions can target it without storing it */
  valueId: string
}

const SEV: Record<Category, Severity> = { email: "medium", phone: "medium", address: "medium", password: "high", secret_key: "high", private_key: "high", recovery: "high", card: "high", ssn: "high", name: "review" }

const RX: Array<{ cat: Category; re: RegExp }> = [
  { cat: "private_key", re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  { cat: "secret_key", re: /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|rpa_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{20,})\b/g },
  { cat: "password", re: /\b(?:password|passwd|passcode|pin code|PIN)\s*(?:is|=|:)\s*["'`]?([^\s"'`]{4,})/gi },
  { cat: "recovery", re: /\b(?:recovery (?:codes?|key|phrase|email)|backup codes?|seed phrase|mnemonic(?: phrase)?|2fa (?:codes?|secret)|secret recovery phrase)\s*(?:is|are|=|:)\s*([^\n]{6,200})/gi },
  { cat: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { cat: "ssn", re: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  { cat: "card", re: /\b(?:\d[ -]?){13,19}\b/g },
  { cat: "phone", re: /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b|\+\d{1,3}[\s.-]?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g },
  { cat: "address", re: /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][a-z]+\s){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Pl|Place|Pkwy|Hwy|Terrace|Cir|Circle)\b\.?(?:,?\s+(?:Apt|Unit|Suite|#)\s*\w+)?/g },
]

/** Capitalised word pairs that are technical/brand vocabulary, not people. Extend via the operator's allow list. */
const NOT_NAMES = new Set(
  "Command Hub,Singular Defense,Defense Solutions,Next Js,Black Aurora,Ghost Root,Signal Frame,Whisper Mesh,Echo Nexus,Kairos Forge,Nova Prime,Grok Bot,Open Webui,Device Bridge,Phone Suite,Truth Lens,Heimdall Health,Model Router,Panel Experts,Rust Desk,Visual Studio,Google Chat,Github Actions,Docker Compose,Machine Learning,Pull Request,Read Only,United States,New York,Los Angeles,San Francisco".split(",").map((s) => s.toLowerCase()),
)
const NAME_RE = /\b([A-Z][a-z]{1,15})\s+([A-Z][a-z]{1,20}|[A-Z]\.)(?:\s+([A-Z][a-z]{1,20}))?\b/g
const STOP_FIRST = new Set("The,This,That,These,Those,When,Where,What,Why,How,If,Then,And,But,For,With,From,Into,Over,Under,Step,Phase,Layer,Mode,Node,Module,Tier,Test,Use,Run,Add,See,Set,Get,Make,Build,Open,Close,Read,Write,Note,Status,Section,Part,Table,Figure,Model,Agent,Project,Operation,Ghost,Signal,Echo,Sigil,Harmonic,Quantum,Symbolic,Neural,Local,Cloud,Data,File,User,Operator,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday,January,February,March,April,May,June,July,August,September,October,November,December,Dear,Hello,Thanks,Yes,No,Okay,Got,Let,Here,There,Now,All,Each,Every,Some,Any,One,Two,Three,Primary,Main,Core,Custom,Real,Full,Final,New,Old".split(","))

const PLACEHOLDER = /(your|here|example|placeholder|xxxx|changeme|<|\$\{|\*\*\*|•)/i
/** a recovery mention only counts when it carries a value: a code-like token or a 12/24-word phrase */
const RECOVERY_VALUE = /(?:\b(?=[A-Za-z0-9-]*\d)[A-Za-z0-9]{4,}(?:-[A-Za-z0-9]{4,})+\b)|(?:\b[a-z]{3,8}\b(?:\s+\b[a-z]{3,8}\b){11,})|(?:\b[A-Z0-9]{8,}\b)/

function luhn(d: string): boolean {
  let sum = 0
  let alt = false
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

export const valueId = (v: string) => crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex").slice(0, 16)

export function maskValue(cat: Category, v: string): string {
  const t = v.trim()
  if (cat === "email") {
    const [u, d] = t.split("@")
    return `${u.slice(0, 1)}•••@${d ? d.replace(/^[^.]+/, (m) => m.slice(0, 1) + "•••") : "•••"}`
  }
  if (cat === "phone" || cat === "card" || cat === "ssn") return `•••${t.replace(/\D/g, "").slice(-2)}`
  if (cat === "name") return t.split(/\s+/).map((w) => w.slice(0, 1) + "•••").join(" ")
  return `[${cat}]`
}

export interface ScanOptions {
  /** operator-supplied known names (people) — matched case-insensitively as whole words */
  names?: string[]
  /** capitalised pairs to treat as non-names */
  allow?: string[]
  /** heuristic Firstname Lastname detection (default true) */
  heuristicNames?: boolean
}

export function scanText(text: string, opts: ScanOptions = {}): Finding[] {
  const out: Finding[] = []
  const allow = new Set([...NOT_NAMES, ...(opts.allow ?? []).map((s) => s.toLowerCase())])
  const known = (opts.names ?? []).filter((n) => n.trim().length > 1)
  const knownRe = known.length ? new RegExp(`\\b(${known.map((n) => n.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi") : null
  const lines = text.split("\n")
  lines.forEach((line, i) => {
    const seen = new Set<string>()
    const push = (cat: Category, raw: string) => {
      const key = `${cat}:${raw}`
      if (seen.has(key)) return
      seen.add(key)
      out.push({ category: cat, severity: SEV[cat], line: i + 1, excerpt: maskValue(cat, raw), valueId: valueId(raw) })
    }
    for (const { cat, re } of RX) {
      re.lastIndex = 0
      for (const m of line.matchAll(re)) {
        const raw = cat === "password" ? (m[1] ?? m[0]) : m[0]
        if (cat === "card") {
          const d = raw.replace(/\D/g, "")
          if (d.length < 13 || d.length > 19 || !luhn(d) || /^(\d)\1+$/.test(d)) continue
        }
        if (cat === "phone" && /^\d{4}-\d{2}-\d{2}/.test(raw)) continue
        if ((cat === "secret_key" || cat === "password") && PLACEHOLDER.test(raw)) continue
        if (cat === "password" && /^\d{4}-\d{2}-\d{2}/.test(raw)) continue
        if (cat === "recovery" && !RECOVERY_VALUE.test(m[1] ?? "")) continue
        push(cat, raw)
      }
    }
    if (knownRe) for (const m of line.matchAll(knownRe)) push("name", m[0])
    if (opts.heuristicNames !== false) {
      for (const m of line.matchAll(NAME_RE)) {
        const full = m[0]
        if (STOP_FIRST.has(m[1]) || allow.has(`${m[1]} ${m[2]}`.toLowerCase()) || allow.has(full.toLowerCase())) continue
        if (/^[A-Z][a-z]+\s+(Inc|LLC|Ltd|Labs|Corp|OS|AI|API)\b/.test(full)) continue
        push("name", full)
      }
    }
  })
  return out
}

export interface FileReport {
  file: string
  sha256: string
  bytes: number
  counts: Partial<Record<Category, number>>
  high: number
  findings: Finding[]
}

export interface ReviewReport {
  generatedAt: string
  root: string
  files: FileReport[]
  /** candidate person names across all files: masked label, valueId, count, files — operator decides */
  candidateNames: Array<{ valueId: string; masked: string; count: number; files: number }>
  totals: Partial<Record<Category, number>>
  note: string
}

const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex")

export function walkFiles(root: string, exts = /\.(md|txt|json|jsonl|html?|csv|ya?ml)$/i, max = 20_000): string[] {
  const out: string[] = []
  const rec = (d: string) => {
    if (out.length >= max) return
    let ents: fs.Dirent[] = []
    try {
      ents = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (e.name === "node_modules" || e.name === ".git") continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) rec(p)
      else if (exts.test(e.name)) out.push(p)
    }
  }
  if (fs.statSync(root).isFile()) return [root]
  rec(root)
  return out.sort()
}

export function buildReport(root: string, opts: ScanOptions & { maxBytesPerFile?: number } = {}): ReviewReport {
  const files: FileReport[] = []
  const names = new Map<string, { masked: string; count: number; files: Set<string> }>()
  const totals: Partial<Record<Category, number>> = {}
  for (const f of walkFiles(root)) {
    const buf = fs.readFileSync(f)
    const text = buf.subarray(0, opts.maxBytesPerFile ?? 8 * 1024 * 1024).toString("utf8")
    const findings = scanText(text, opts)
    const counts: Partial<Record<Category, number>> = {}
    for (const x of findings) {
      counts[x.category] = (counts[x.category] ?? 0) + 1
      totals[x.category] = (totals[x.category] ?? 0) + 1
      if (x.category === "name") {
        const n = names.get(x.valueId) ?? { masked: x.excerpt, count: 0, files: new Set<string>() }
        n.count++
        n.files.add(f)
        names.set(x.valueId, n)
      }
    }
    files.push({ file: path.relative(root, f) || path.basename(f), sha256: sha(buf), bytes: buf.length, counts, high: findings.filter((x) => x.severity === "high").length, findings: findings.slice(0, 500) })
  }
  return {
    generatedAt: new Date().toISOString(),
    root,
    files,
    candidateNames: [...names.entries()].map(([valueId, n]) => ({ valueId, masked: n.masked, count: n.count, files: n.files.size })).sort((a, b) => b.count - a.count).slice(0, 2000),
    totals,
    note: "Review only. Approve pseudonyms/exclusions in a decisions file, then run apply. Originals are never modified; nothing is trained or indexed from this report.",
  }
}

export interface Decisions {
  /** exact names (operator-typed) → pseudonym */
  pseudonyms?: Record<string, string>
  /** relative files to leave out entirely */
  excludeFiles?: string[]
  /** categories to mask with [category] in the copies (default: all except name) */
  maskCategories?: Category[]
}

export function redactText(text: string, d: Decisions): string {
  let out = text
  const cats = new Set<Category>(d.maskCategories ?? ["email", "phone", "address", "password", "secret_key", "private_key", "recovery", "card", "ssn"])
  for (const { cat, re } of RX) {
    if (!cats.has(cat)) continue
    re.lastIndex = 0
    out = out.replace(re, (m, g1) => {
      if (cat === "card") {
        const dd = m.replace(/\D/g, "")
        if (!luhn(dd) || dd.length < 13) return m
      }
      if (cat === "password" && g1) return m.replace(g1, "[password]")
      return cat === "private_key" ? "[private_key]" : `[${cat}]`
    })
  }
  for (const [name, alias] of Object.entries(d.pseudonyms ?? {})) {
    if (!name.trim()) continue
    out = out.replace(new RegExp(`\\b${name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), alias)
  }
  return out
}

/** Write redacted copies to outDir. Returns per-file hashes and proves originals are unchanged. */
export function applyDecisions(root: string, outDir: string, d: Decisions) {
  const rootAbs = path.resolve(root)
  const outAbs = path.resolve(outDir)
  if (outAbs === rootAbs || outAbs.startsWith(rootAbs + path.sep)) throw new Error("output dir must be outside the originals")
  const exclude = new Set(d.excludeFiles ?? [])
  const written: Array<{ file: string; originalSha256: string; redactedSha256: string }> = []
  const skipped: string[] = []
  for (const f of walkFiles(rootAbs)) {
    const rel = path.relative(rootAbs, f) || path.basename(f)
    if (exclude.has(rel)) {
      skipped.push(rel)
      continue
    }
    const before = fs.readFileSync(f)
    const red = redactText(before.toString("utf8"), d)
    const dest = path.join(outAbs, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, red)
    const after = fs.readFileSync(f)
    if (sha(after) !== sha(before)) throw new Error(`original changed during apply: ${rel}`)
    written.push({ file: rel, originalSha256: sha(before), redactedSha256: sha(red) })
  }
  return { outDir: outAbs, written, skipped, originalsUnchanged: true }
}
