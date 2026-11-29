/**
 * yaml-lite — a strict, dependency-free parser for the small YAML subset used by config/echonexus/*.yaml.
 *
 * Supported: `key: value` maps nested by 2-space indentation, `- item` lists (scalars or maps), inline
 * lists `[a, b]`, quoted strings, numbers, true/false/null, and `#` comments. Anything else (anchors,
 * multi-line scalars, tabs, flow maps) throws with a line number instead of guessing. The hub ships no
 * YAML package, and the registries/policy are operator-edited, so failing loudly is the safe default.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
export type YamlValue = string | number | boolean | null | YamlValue[] | { [k: string]: YamlValue }

type Line = { n: number; indent: number; text: string }

function stripComment(s: string): string {
  let q: string | null = null
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === q) q = null
    } else if (c === '"' || c === "'") q = c
    else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i)
  }
  return s
}

function splitInline(body: string, n: number): string[] {
  const out: string[] = []
  let cur = ""
  let q: string | null = null
  for (const c of body) {
    if (q) {
      cur += c
      if (c === q) q = null
    } else if (c === '"' || c === "'") {
      q = c
      cur += c
    } else if (c === ",") {
      out.push(cur.trim())
      cur = ""
    } else if (c === "[" || c === "{") throw new Error(`yaml-lite line ${n}: nested flow collections are not supported`)
    else cur += c
  }
  if (q) throw new Error(`yaml-lite line ${n}: unterminated quote`)
  if (cur.trim()) out.push(cur.trim())
  return out
}

export function parseScalar(raw: string, n = 0): YamlValue {
  const s = raw.trim()
  if (s === "" || s === "~" || s === "null") return null
  if (s === "true") return true
  if (s === "false") return false
  if (s.startsWith("[")) {
    if (!s.endsWith("]")) throw new Error(`yaml-lite line ${n}: unterminated inline list`)
    return splitInline(s.slice(1, -1), n).map((x) => parseScalar(x, n))
  }
  if (s.startsWith("{")) throw new Error(`yaml-lite line ${n}: flow maps are not supported`)
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
    const inner = s.slice(1, -1)
    return s[0] === '"' ? inner.replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/\\\\/g, "\\") : inner.replace(/''/g, "'")
  }
  if (s.startsWith("&") || s.startsWith("*") || s === "|" || s === ">" || s.startsWith("|") || s.startsWith(">"))
    throw new Error(`yaml-lite line ${n}: anchors/aliases/block scalars are not supported`)
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  return s
}

function keyValue(text: string, n: number): { key: string; rest: string } | null {
  let q: string | null = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === q) q = null
    } else if (c === '"' || c === "'") q = c
    else if (c === ":" && (i === text.length - 1 || text[i + 1] === " ")) {
      let key = text.slice(0, i).trim()
      if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1)
      if (!key) throw new Error(`yaml-lite line ${n}: empty key`)
      return { key, rest: text.slice(i + 1).trim() }
    }
  }
  return null
}

export function parseYamlLite(src: string): YamlValue {
  const lines: Line[] = []
  src.split(/\r?\n/).forEach((raw, i) => {
    if (raw.includes("\t")) throw new Error(`yaml-lite line ${i + 1}: tabs are not allowed`)
    const t = stripComment(raw).replace(/\s+$/, "")
    if (!t.trim() || t.trim() === "---") return
    lines.push({ n: i + 1, indent: t.length - t.trimStart().length, text: t.trim() })
  })
  let pos = 0

  function block(indent: number): YamlValue {
    if (pos >= lines.length) return null
    return lines[pos].text.startsWith("- ") || lines[pos].text === "-" ? list(indent) : map(indent)
  }

  function valueAfter(rest: string, parentIndent: number, n: number): YamlValue {
    if (rest !== "") return parseScalar(rest, n)
    if (pos < lines.length && lines[pos].indent > parentIndent) return block(lines[pos].indent)
    if (pos < lines.length && lines[pos].indent === parentIndent && lines[pos].text.startsWith("- ")) return list(parentIndent)
    return null
  }

  function map(indent: number): { [k: string]: YamlValue } {
    const out: { [k: string]: YamlValue } = {}
    while (pos < lines.length) {
      const l = lines[pos]
      if (l.indent < indent) break
      if (l.indent > indent) throw new Error(`yaml-lite line ${l.n}: unexpected indentation`)
      if (l.text.startsWith("- ")) break
      const kv = keyValue(l.text, l.n)
      if (!kv) throw new Error(`yaml-lite line ${l.n}: expected "key: value"`)
      if (Object.prototype.hasOwnProperty.call(out, kv.key)) throw new Error(`yaml-lite line ${l.n}: duplicate key "${kv.key}"`)
      pos++
      out[kv.key] = valueAfter(kv.rest, indent, l.n)
    }
    return out
  }

  function list(indent: number): YamlValue[] {
    const out: YamlValue[] = []
    while (pos < lines.length) {
      const l = lines[pos]
      if (l.indent < indent) break
      if (l.indent > indent) throw new Error(`yaml-lite line ${l.n}: unexpected indentation`)
      if (!(l.text.startsWith("- ") || l.text === "-")) break
      const item = l.text === "-" ? "" : l.text.slice(2)
      const kv = item.startsWith("[") || item.startsWith('"') || item.startsWith("'") ? null : keyValue(item, l.n)
      if (kv) {
        // "- key: value" starts a map whose remaining keys sit at indent+2
        const childIndent = indent + 2
        lines[pos] = { n: l.n, indent: childIndent, text: item }
        out.push(map(childIndent))
      } else {
        pos++
        out.push(item === "" ? valueAfter("", indent, l.n) : parseScalar(item, l.n))
      }
    }
    return out
  }

  const v = block(lines.length ? lines[0].indent : 0)
  if (pos < lines.length) throw new Error(`yaml-lite line ${lines[pos].n}: could not parse`)
  return v
}
