/**
 * Companion Core — operator-configurable persistent identity (replaces the hardcoded persona string).
 *
 * Two layers:
 *   1. shipped defaults in the image: companion/{identity.yaml,SOUL.md,USER.md,MEMORY.md,METHODOLOGY.md}
 *   2. operator layer on the persistent volume: $COMPANION_STATE_DIR/identity/ (same file names). Field-by-field
 *      (identity.yaml) and file-by-file (markdown) the operator layer wins.
 * CAPABILITIES.md is generated from the live tool registry, never hand-written.
 * Every field/document carries provenance (layer, path, sha256, and for fields: source / updated_by / updated_at).
 * The companion has no tool that writes here; identity paths are privileged in the policy engine (human approval).
 * HOLD_VYRNA_UNSYNC — no historical AI-twin lineage is seeded; defaults are neutral.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

type Env = Record<string, string | undefined>

export interface FieldProvenance {
  value: string | string[] | null
  source: string
  updated_by: string | null
  updated_at: string | null
  layer: "default" | "operator"
}

export interface IdentityDoc {
  name: string
  layer: "default" | "operator" | "generated"
  path: string | null
  sha256: string
  text: string
}

export interface Identity {
  fields: Record<string, FieldProvenance>
  docs: Record<string, IdentityDoc>
  stateDir: string
  defaultsDir: string
}

export const IDENTITY_DOCS = ["SOUL.md", "USER.md", "MEMORY.md", "METHODOLOGY.md"] as const

export function stateDir(env: Env = process.env): string {
  return env.COMPANION_STATE_DIR?.trim() || path.join(process.cwd(), "local-data", "companion-state")
}
export function defaultsDir(root = process.cwd()): string {
  return path.join(root, "companion")
}

/** Minimal YAML subset: top-level maps of scalars and one-level lists (the identity.yaml shape). */
export function parseIdentityYaml(src: string): Record<string, Record<string, string | string[]>> {
  const out: Record<string, Record<string, string | string[]>> = {}
  let top: string | null = null
  let listKey: string | null = null
  for (const raw of src.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue
    const m0 = /^([A-Za-z_][\w-]*):\s*$/.exec(raw)
    if (m0) {
      top = m0[1]
      out[top] = {}
      listKey = null
      continue
    }
    const m1 = /^ {2}([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw)
    if (m1 && top) {
      const v = m1[2].trim().replace(/^["'](.*)["']$/, "$1")
      out[top][m1[1]] = v
      listKey = v === "" ? m1[1] : null
      continue
    }
    const m2 = /^ {4}- (.*)$/.exec(raw)
    if (m2 && top && listKey) {
      const cur = out[top][listKey]
      out[top][listKey] = [...(Array.isArray(cur) ? cur : []), m2[1].trim().replace(/^["'](.*)["']$/, "$1")]
    }
  }
  return out
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")

function readIf(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8")
  } catch {
    return null
  }
}

export function loadIdentity(env: Env = process.env, root = process.cwd()): Identity {
  const sd = stateDir(env)
  const dd = defaultsDir(root)
  const fields: Record<string, FieldProvenance> = {}
  const layers: Array<["default" | "operator", string]> = [
    ["default", path.join(dd, "identity.yaml")],
    ["operator", path.join(sd, "identity", "identity.yaml")],
  ]
  for (const [layer, f] of layers) {
    const src = readIf(f)
    if (!src) continue
    for (const [k, v] of Object.entries(parseIdentityYaml(src))) {
      const val = v.value
      fields[k] = {
        value: Array.isArray(val) ? val : val === undefined || val === "" ? null : String(val),
        source: String(v.source ?? (layer === "operator" ? "operator edit" : "shipped-default")),
        updated_by: v.updated_by ? String(v.updated_by) : null,
        updated_at: v.updated_at ? String(v.updated_at) : null,
        layer,
      }
    }
  }
  const docs: Record<string, IdentityDoc> = {}
  for (const name of IDENTITY_DOCS) {
    const op = path.join(sd, "identity", name)
    const def = path.join(dd, name)
    const opText = readIf(op)
    const text = opText ?? readIf(def) ?? ""
    docs[name] = { name, layer: opText !== null ? "operator" : "default", path: opText !== null ? op : fs.existsSync(def) ? def : null, sha256: sha(text), text }
  }
  return { fields, docs, stateDir: sd, defaultsDir: dd }
}

/** CAPABILITIES.md generated from the live registry (namespaces → tools with risk). */
export function capabilitiesMarkdown(tools: Array<{ name: string; risk: string; description: string }>): IdentityDoc {
  const groups = new Map<string, string[]>()
  for (const t of tools) {
    const ns = t.name.split(".")[0]
    groups.set(ns, [...(groups.get(ns) ?? []), `- \`${t.name}\` [${t.risk}] ${t.description.split(/[.(—]/)[0].trim()}`])
  }
  const text = ["# CAPABILITIES — generated from the live tool registry (do not edit)", "", ...[...groups].flatMap(([ns, lines]) => [`## ${ns}`, ...lines, ""])].join("\n")
  return { name: "CAPABILITIES.md", layer: "generated", path: null, sha256: sha(text), text }
}

const stripComments = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim()

export const MODES = ["conversation", "engineering", "research", "exploration", "symbolic", "collaboration", "verification"] as const
export type Mode = (typeof MODES)[number]

/** "engineering+verification" / ["research","exploration"] → known modes (unknown names dropped). Modes confer NO permissions. */
export function parseModes(mode: string | string[] | undefined | null): Mode[] {
  const raw = Array.isArray(mode) ? mode : String(mode ?? "").split(/[+,\s]+/)
  return [...new Set(raw.map((m) => m.trim().toLowerCase()).filter((m): m is Mode => (MODES as readonly string[]).includes(m)))]
}

/** Tool-selection bias per mode: extra query terms for relevance ranking only — never an allow-list or a grant. */
export const MODE_TOOL_TERMS: Record<Mode, string> = {
  conversation: "",
  engineering: "read file search patch edit run tests typecheck git diff commit",
  research: "knowledge search docs memory recall",
  exploration: "list files modules context search",
  symbolic: "knowledge search glyph",
  collaboration: "modules context service status",
  verification: "run tests typecheck git diff status",
}

/** Tools offered first in each mode (selection priority only — never an allow-list or a grant). */
export const MODE_ESSENTIAL_TOOLS: Record<Mode, string[]> = {
  conversation: [],
  engineering: ["workspace.read_file", "workspace.search", "workspace.apply_patch", "dev.run_tests", "git.diff"],
  research: ["knowledge.search", "memory.recall", "workspace.search"],
  exploration: ["workspace.list_files", "commandhub.list_modules", "knowledge.search"],
  symbolic: ["knowledge.search"],
  collaboration: ["commandhub.list_modules", "commandhub.get_service_status"],
  verification: ["dev.run_tests", "dev.typecheck", "git.diff"],
}

function modeSection(methodology: string, modes: Mode[]): string {
  const parts = methodology.split(/^## /m)
  return modes
    .map((mode) => parts.find((p) => p.toLowerCase().startsWith(mode)))
    .filter(Boolean)
    .map((p) => `## ${String(p).trim()}`)
    .join("\n\n")
}

/**
 * The identity part of the system prompt. Bounded: each document is capped so identity can never crowd out the
 * task (the old persona string + full tool catalog is what made a bare "Hello" expensive).
 */
export function identityPrompt(id: Identity, opts: { mode?: string | string[]; capChars?: number } = {}): { text: string; parts: Record<string, number>; modes: Mode[] } {
  const cap = opts.capChars ?? 1400
  const f = (k: string) => {
    const v = id.fields[k]?.value
    return Array.isArray(v) ? v.join(", ") : v ?? ""
  }
  const picked = parseModes(opts.mode)
  const modes: Mode[] = picked.length ? picked : parseModes(f("default_mode")).length ? parseModes(f("default_mode")) : ["conversation"]
  const mode = modes.join(" + ")
  const head = [
    `You are ${f("display_name") || f("name") || "the Companion"}${f("role") ? ` — ${f("role")}` : ""}.`,
    f("operator_name") ? `The operator's name is ${f("operator_name")}.` : "You do not know the operator's name unless they tell you.",
    f("speaking_style") ? `Style: ${f("speaking_style")}.` : "",
    `Working mode: ${mode} (modes shape focus only; permissions are enforced by the hub).`,
  ]
    .filter(Boolean)
    .join(" ")
  const take = (name: string, text: string) => {
    const t = stripComments(text)
    return t.length > cap ? t.slice(0, cap) + "…" : t
  }
  const soul = take("SOUL.md", id.docs["SOUL.md"]?.text ?? "")
  const user = take("USER.md", id.docs["USER.md"]?.text ?? "")
  const memory = take("MEMORY.md", id.docs["MEMORY.md"]?.text ?? "")
  const method = take("METHODOLOGY.md", modeSection(id.docs["METHODOLOGY.md"]?.text ?? "", modes))
  const blocks = [head, soul, user, memory.replace(/^# MEMORY[^\n]*\n?/, "").trim() ? memory : "", method].filter(Boolean)
  const text = blocks.join("\n\n")
  return { text, parts: { header: head.length, soul: soul.length, user: user.length, memory: memory.length, methodology: method.length }, modes }
}

/** Provenance view for the operator UI / API (no document bodies). */
export function identityProvenance(id: Identity) {
  return {
    stateDir: id.stateDir,
    defaultsDir: id.defaultsDir,
    fields: id.fields,
    docs: Object.values(id.docs).map((d) => ({ name: d.name, layer: d.layer, path: d.path, sha256: d.sha256, chars: d.text.length })),
  }
}
