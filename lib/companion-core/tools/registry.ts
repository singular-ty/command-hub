/**
 * Companion Core — tool registry. Every tool has a JSON schema; arguments are validated before authorization and
 * execution, so a malformed model call is rejected with a precise error instead of running. Results are real outputs
 * of the tool's run() — the registry never synthesises one.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { JsonSchema, RiskClass, ToolDef } from "../types"
import type { ModelToolSpec } from "../model/adapter"

export function validate(schema: JsonSchema, value: unknown, at = "args"): string[] {
  const errs: string[] = []
  const t = schema.type
  if (t === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [`${at}: expected object`]
    const o = value as Record<string, unknown>
    for (const r of schema.required ?? []) if (o[r] === undefined || o[r] === null) errs.push(`${at}.${r}: required`)
    for (const [k, v] of Object.entries(o)) {
      const sub = schema.properties?.[k]
      if (!sub) {
        if (schema.additionalProperties === false) errs.push(`${at}.${k}: unknown property`)
        continue
      }
      if (v !== undefined && v !== null) errs.push(...validate(sub, v, `${at}.${k}`))
    }
    return errs
  }
  if (t === "array") {
    if (!Array.isArray(value)) return [`${at}: expected array`]
    if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items!, v, `${at}[${i}]`)))
    return errs
  }
  if (t === "string") {
    if (typeof value !== "string") return [`${at}: expected string`]
    if (schema.maxLength && value.length > schema.maxLength) errs.push(`${at}: longer than ${schema.maxLength}`)
  } else if (t === "number" || t === "integer") {
    if (typeof value !== "number" || !Number.isFinite(value)) return [`${at}: expected ${t}`]
    if (t === "integer" && !Number.isInteger(value)) errs.push(`${at}: expected integer`)
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${at}: < ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${at}: > ${schema.maximum}`)
  } else if (t === "boolean") {
    if (typeof value !== "boolean") return [`${at}: expected boolean`]
  }
  if (schema.enum && !schema.enum.includes(value as string | number)) errs.push(`${at}: must be one of ${schema.enum.join("|")}`)
  return errs
}

export class ToolRegistry {
  private tools = new Map<string, ToolDef>()

  register(def: ToolDef): this {
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(def.name)) throw new Error(`bad tool name ${def.name} (use namespace.verb)`)
    if (this.tools.has(def.name)) throw new Error(`duplicate tool ${def.name}`)
    if (def.parameters.type !== "object") throw new Error(`${def.name}: parameters must be an object schema`)
    this.tools.set(def.name, def)
    return this
  }

  registerAll(defs: ToolDef[]): this {
    for (const d of defs) this.register(d)
    return this
  }

  get(name: string): ToolDef | undefined {
    return this.tools.get(name)
  }

  list(filter?: { maxRisk?: RiskClass; prefix?: string[] }): ToolDef[] {
    const order: RiskClass[] = ["read", "memory", "write", "exec", "destructive", "privileged"]
    const cap = filter?.maxRisk ? order.indexOf(filter.maxRisk) : order.length
    return [...this.tools.values()].filter((t) => order.indexOf(t.risk) <= cap && (!filter?.prefix || filter.prefix.some((p) => t.name.startsWith(p))))
  }

  specs(defs = this.list()): ModelToolSpec[] {
    return defs.map((d) => ({ name: d.name, description: `${d.description} [risk:${d.risk}]`, parameters: d.parameters }))
  }

  /** Effective risk for this call (a tool may escalate per-argument, never de-escalate below its declared class). */
  riskOf(def: ToolDef, args: Record<string, unknown>): RiskClass {
    const order: RiskClass[] = ["read", "memory", "write", "exec", "destructive", "privileged"]
    const r = def.classify?.(args) ?? def.risk
    return order.indexOf(r) >= order.indexOf(def.risk) ? r : def.risk
  }

  describe() {
    return this.list().map((d) => ({ name: d.name, risk: d.risk, description: d.description, parameters: d.parameters }))
  }
}

export const obj = (properties: Record<string, JsonSchema> = {}, required: string[] = []): JsonSchema => ({ type: "object", properties, required, additionalProperties: false })
export const str = (description: string, maxLength = 4000): JsonSchema => ({ type: "string", description, maxLength })
export const int = (description: string, minimum?: number, maximum?: number): JsonSchema => ({ type: "integer", description, minimum, maximum })
