/**
 * Companion Core — CommandHub module registration contract. A module declares what it is and what the companion may
 * read, write and invoke, so new modules become usable by the companion without a bespoke chatbot integration.
 * Sources: every existing Module Bay manifest (lib/modules/registry — read, never modified) is exposed with an empty
 * action list; modules opt in by shipping modules/<id>/companion.json or calling registerModuleContract() server-side.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { listModules } from "@/lib/modules/registry"
import type { JsonSchema, RiskClass } from "../types"
import { validate } from "../tools/registry"

export interface ModuleAction {
  name: string
  description: string
  risk: RiskClass
  parameters: JsonSchema
  /** hub API the action maps to (executed by a future commandhub.execute_module_action through policy) */
  endpoint?: { method: "GET" | "POST"; path: string }
}

export interface ModuleContract {
  id: string
  purpose: string
  version: string
  route: string | null
  actions: ModuleAction[]
  readableState: JsonSchema | null
  writableState: JsonSchema | null
  schemas: Record<string, JsonSchema>
  permissions: string[]
  events: string[]
  mcpResources: string[]
  docs: string[]
  health: { kind: "http"; path: string } | { kind: "none" }
  /** where this contract came from */
  source: "manifest" | "companion.json" | "registered"
}

const ACTION_SCHEMA: JsonSchema = {
  type: "object",
  required: ["name", "description", "risk", "parameters"],
  properties: {
    name: { type: "string", maxLength: 80 },
    description: { type: "string", maxLength: 2000 },
    risk: { type: "string", enum: ["read", "write", "exec", "destructive", "privileged"] },
    parameters: { type: "object" },
  },
}

export function validateContract(c: unknown): string[] {
  const errs = validate(
    {
      type: "object",
      required: ["id", "purpose", "version", "actions", "permissions"],
      properties: {
        id: { type: "string", maxLength: 80 },
        purpose: { type: "string", maxLength: 4000 },
        version: { type: "string", maxLength: 40 },
        actions: { type: "array", items: ACTION_SCHEMA },
        permissions: { type: "array", items: { type: "string", maxLength: 40 } },
        events: { type: "array", items: { type: "string", maxLength: 120 } },
        mcpResources: { type: "array", items: { type: "string", maxLength: 300 } },
        docs: { type: "array", items: { type: "string", maxLength: 300 } },
      },
    },
    c,
    "contract",
  )
  const o = c as { id?: string; actions?: Array<{ name?: string; parameters?: { type?: string } }> }
  if (o?.id && !/^[a-z0-9][a-z0-9-]{1,79}$/.test(o.id)) errs.push("contract.id: lowercase slug required")
  for (const a of o?.actions ?? []) if (a?.parameters && a.parameters.type !== "object") errs.push(`contract.actions.${a.name}: parameters must be an object schema`)
  return errs
}

const registered = new Map<string, ModuleContract>()

/** Server-side registration (module code at import time). Not exposed as a model tool. */
export function registerModuleContract(c: Omit<ModuleContract, "source">): { ok: true } | { ok: false; errors: string[] } {
  const errors = validateContract(c)
  if (errors.length) return { ok: false, errors }
  registered.set(c.id, { ...c, source: "registered" })
  return { ok: true }
}

function fromCompanionJson(root: string, dirName: string): ModuleContract | null {
  const f = path.join(root, "modules", dirName, "companion.json")
  if (!fs.existsSync(f)) return null
  try {
    const j = JSON.parse(fs.readFileSync(f, "utf8")) as ModuleContract
    if (validateContract(j).length) return null
    return { ...j, readableState: j.readableState ?? null, writableState: j.writableState ?? null, schemas: j.schemas ?? {}, events: j.events ?? [], mcpResources: j.mcpResources ?? [], docs: j.docs ?? [], health: j.health ?? { kind: "none" }, route: j.route ?? null, source: "companion.json" }
  } catch {
    return null
  }
}

export function listContracts(root = process.cwd()): { contracts: ModuleContract[]; invalid: Array<{ file: string; errors: string[] }> } {
  const out = new Map<string, ModuleContract>()
  for (const m of listModules({ includeDevOnly: true })) {
    out.set(m.id, {
      id: m.id,
      purpose: m.description,
      version: m.version,
      route: m.route ?? null,
      actions: [],
      readableState: null,
      writableState: null,
      schemas: {},
      permissions: m.permissions,
      events: [],
      mcpResources: [],
      docs: [],
      health: { kind: "none" },
      source: "manifest",
    })
  }
  const invalid: Array<{ file: string; errors: string[] }> = []
  let dirs: string[] = []
  try {
    dirs = fs.readdirSync(path.join(root, "modules"))
  } catch {
    /* no modules dir */
  }
  for (const d of dirs) {
    const f = path.join(root, "modules", d, "companion.json")
    if (!fs.existsSync(f)) continue
    const c = fromCompanionJson(root, d)
    if (c) out.set(c.id, { ...out.get(c.id), ...c })
    else {
      let errors = ["unparseable JSON"]
      try {
        errors = validateContract(JSON.parse(fs.readFileSync(f, "utf8")))
      } catch {
        /* keep */
      }
      invalid.push({ file: path.relative(root, f), errors })
    }
  }
  for (const [k, v] of registered) out.set(k, { ...out.get(k), ...v })
  return { contracts: [...out.values()].sort((a, b) => a.id.localeCompare(b.id)), invalid }
}
