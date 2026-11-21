/**
 * JSONPath / jq-ish query engine over in-memory JSON.
 * Supports: $, .key, ["key"], [n], [*], [start:end], ..key, [?(@.k==v)],
 * and bare `.foo.bar` (implicit $). No external deps.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type JsonMatch = { path: string; value: unknown }

type Frame = { value: unknown; path: string }

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v)
}

function quoteKey(k: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`
}

/** Tokenize a JSONPath-ish expression into a list of step strings. */
function tokenize(expr: string): string[] {
  const raw = expr.trim()
  if (!raw) throw new Error("empty_expression")
  let s = raw.startsWith("$") ? raw.slice(1) : raw
  if (s.startsWith(".") || s.startsWith("[")) {
    /* ok */
  } else if (s.length === 0) {
    return []
  } else {
    s = "." + s
  }
  const steps: string[] = []
  let i = 0
  while (i < s.length) {
    if (s[i] === ".") {
      if (s[i + 1] === ".") {
        // recursive descent ..name or ..*
        i += 2
        if (s[i] === "*") {
          steps.push("..*")
          i += 1
          continue
        }
        const m = s.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)
        if (!m) throw new Error("bad_recursive_descent")
        steps.push(".." + m[0])
        i += m[0].length
        continue
      }
      i += 1
      if (s[i] === "*") {
        steps.push(".*")
        i += 1
        continue
      }
      const m = s.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)
      if (!m) throw new Error("bad_dot_key")
      steps.push("." + m[0])
      i += m[0].length
      continue
    }
    if (s[i] === "[") {
      const close = s.indexOf("]", i)
      if (close < 0) throw new Error("unclosed_bracket")
      steps.push(s.slice(i, close + 1))
      i = close + 1
      continue
    }
    throw new Error(`unexpected_char_at_${i}`)
  }
  return steps
}

function parseFilter(body: string): (v: unknown) => boolean {
  // [?(@.field==value)] / [?(@.field!='x')] / [?(@.field)] / [?(@.n>1)]
  const inner = body.replace(/^\?\(\s*/, "").replace(/\s*\)$/, "").trim()
  if (!inner.startsWith("@")) throw new Error("filter_must_use_@")
  const m = inner.match(/^@((?:\.[A-Za-z_][A-Za-z0-9_]*)+)(?:\s*(==|!=|>=|<=|>|<)\s*(.+))?$/)
  if (!m) throw new Error("unsupported_filter")
  const pathKeys = m[1].slice(1).split(".").filter(Boolean)
  const op = m[2] as string | undefined
  const rawRhs = m[3] as string | undefined

  const read = (root: unknown): unknown => {
    let cur: unknown = root
    for (const k of pathKeys) {
      if (cur == null || (typeof cur !== "object" && !Array.isArray(cur))) return undefined
      cur = (cur as Record<string, unknown>)[k]
    }
    return cur
  }

  if (!op) {
    return (v) => {
      const got = read(v)
      return got !== undefined && got !== null && got !== false && got !== ""
    }
  }

  let rhs: unknown = rawRhs!.trim()
  if ((rhs as string).startsWith("'") && (rhs as string).endsWith("'")) {
    rhs = (rhs as string).slice(1, -1).replace(/''/g, "'")
  } else if ((rhs as string).startsWith('"') && (rhs as string).endsWith('"')) {
    rhs = JSON.parse(rhs as string)
  } else if ((rhs as string) === "true") rhs = true
  else if ((rhs as string) === "false") rhs = false
  else if ((rhs as string) === "null") rhs = null
  else if (/^-?\d+(\.\d+)?$/.test(rhs as string)) rhs = Number(rhs)

  return (v) => {
    const lhs = read(v)
    switch (op) {
      case "==":
        return lhs === rhs
      case "!=":
        return lhs !== rhs
      case ">":
        return typeof lhs === "number" && typeof rhs === "number" && lhs > rhs
      case "<":
        return typeof lhs === "number" && typeof rhs === "number" && lhs < rhs
      case ">=":
        return typeof lhs === "number" && typeof rhs === "number" && lhs >= rhs
      case "<=":
        return typeof lhs === "number" && typeof rhs === "number" && lhs <= rhs
      default:
        return false
    }
  }
}

function applyStep(frames: Frame[], step: string): Frame[] {
  const out: Frame[] = []

  if (step.startsWith("..")) {
    const key = step.slice(2)
    const visit = (v: unknown, p: string) => {
      if (key === "*") {
        out.push({ value: v, path: p })
      } else if (isObject(v) && Object.prototype.hasOwnProperty.call(v, key)) {
        out.push({ value: v[key], path: p + quoteKey(key) })
      } else if (Array.isArray(v)) {
        /* fall through to recurse */
      }
      if (Array.isArray(v)) {
        v.forEach((child, i) => visit(child, `${p}[${i}]`))
      } else if (isObject(v)) {
        for (const [k, child] of Object.entries(v)) visit(child, p + quoteKey(k))
      }
    }
    for (const f of frames) visit(f.value, f.path)
    return out
  }

  if (step === ".*" || step === "[*]") {
    for (const f of frames) {
      if (Array.isArray(f.value)) {
        f.value.forEach((child, i) => out.push({ value: child, path: `${f.path}[${i}]` }))
      } else if (isObject(f.value)) {
        for (const [k, child] of Object.entries(f.value)) {
          out.push({ value: child, path: f.path + quoteKey(k) })
        }
      }
    }
    return out
  }

  if (step.startsWith(".") && !step.startsWith("..")) {
    const key = step.slice(1)
    for (const f of frames) {
      if (isObject(f.value) && Object.prototype.hasOwnProperty.call(f.value, key)) {
        out.push({ value: f.value[key], path: f.path + quoteKey(key) })
      }
    }
    return out
  }

  if (step.startsWith("[") && step.endsWith("]")) {
    const body = step.slice(1, -1).trim()

    // ['key'] or ["key"]
    const strKey = body.match(/^(['"])(.*?)\1$/)
    if (strKey) {
      const key = strKey[2]
      for (const f of frames) {
        if (isObject(f.value) && Object.prototype.hasOwnProperty.call(f.value, key)) {
          out.push({ value: f.value[key], path: f.path + quoteKey(key) })
        }
      }
      return out
    }

    // [?(...)]
    if (body.startsWith("?")) {
      const pred = parseFilter(body)
      for (const f of frames) {
        if (Array.isArray(f.value)) {
          f.value.forEach((child, i) => {
            if (pred(child)) out.push({ value: child, path: `${f.path}[${i}]` })
          })
        } else if (isObject(f.value) && pred(f.value)) {
          out.push(f)
        }
      }
      return out
    }

    // [start:end] or [n]
    if (/^-?\d+:-?\d*$|^-?\d*:-?\d+$/.test(body) || body === ":") {
      const [a, b] = body.split(":")
      for (const f of frames) {
        if (!Array.isArray(f.value)) continue
        const len = f.value.length
        let start = a === "" || a === undefined ? 0 : Number(a)
        let end = b === "" || b === undefined ? len : Number(b)
        if (start < 0) start = Math.max(0, len + start)
        if (end < 0) end = Math.max(0, len + end)
        start = Math.max(0, Math.min(len, start))
        end = Math.max(0, Math.min(len, end))
        for (let i = start; i < end; i++) {
          out.push({ value: f.value[i], path: `${f.path}[${i}]` })
        }
      }
      return out
    }

    if (/^-?\d+$/.test(body)) {
      const idx = Number(body)
      for (const f of frames) {
        if (!Array.isArray(f.value)) continue
        const i = idx < 0 ? f.value.length + idx : idx
        if (i >= 0 && i < f.value.length) {
          out.push({ value: f.value[i], path: `${f.path}[${i}]` })
        }
      }
      return out
    }

    throw new Error(`unsupported_bracket_${body.slice(0, 40)}`)
  }

  throw new Error(`unknown_step_${step}`)
}

/**
 * Evaluate a JSONPath-ish expression against a JSON value.
 * Returns matching {path, value} pairs, capped at `limit`.
 */
export function jsonPathQuery(
  root: unknown,
  expression: string,
  limit = 500,
): { matches: JsonMatch[]; truncated: boolean } {
  const steps = tokenize(expression)
  let frames: Frame[] = [{ value: root, path: "$" }]
  for (const step of steps) {
    frames = applyStep(frames, step)
    if (frames.length > limit * 4) {
      // soft cap during evaluation to avoid blowups; final truncate below
      frames = frames.slice(0, limit * 4)
    }
  }
  const truncated = frames.length > limit
  const matches = frames.slice(0, limit).map((f) => ({ path: f.path, value: f.value }))
  return { matches, truncated }
}

/**
 * Grep-like text search: walk the tree, return paths whose stringified value
 * contains `needle` (case-insensitive).
 */
export function jsonTextSearch(
  root: unknown,
  needle: string,
  limit = 500,
): { matches: JsonMatch[]; truncated: boolean } {
  const n = needle.trim().toLowerCase()
  if (!n) throw new Error("empty_needle")
  const matches: JsonMatch[] = []
  let truncated = false

  const visit = (v: unknown, p: string) => {
    if (matches.length >= limit) {
      truncated = true
      return
    }
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      if (String(v).toLowerCase().includes(n)) matches.push({ path: p, value: v })
      return
    }
    if (Array.isArray(v)) {
      v.forEach((child, i) => visit(child, `${p}[${i}]`))
      return
    }
    if (isObject(v)) {
      for (const [k, child] of Object.entries(v)) {
        if (k.toLowerCase().includes(n)) {
          if (matches.length < limit) matches.push({ path: p + quoteKey(k), value: child })
          else truncated = true
        }
        visit(child, p + quoteKey(k))
      }
    }
  }
  visit(root, "$")
  return { matches, truncated }
}
