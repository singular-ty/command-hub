/**
 * Bug-bounty scope matching (osec5). Pure, no I/O. FAIL-CLOSED semantics:
 *   "app.example.com"     exact host only (no implicit subdomains)
 *   "*.example.com"       any subdomain of example.com (NOT the apex)
 *   "10.0.0.0/24"         IPv4 CIDR;  "10.0.0.7" exact IP
 *   "https://x.y/path"    reduced to its host
 *   "!admin.example.com"  explicit OUT-OF-SCOPE entry; it beats any include
 * Anything unparseable never matches.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export function normalizeAsset(raw: string): string {
  let s = String(raw || "").trim().toLowerCase()
  if (!s) return ""
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) {
    try {
      s = new URL(s).hostname
    } catch {
      return ""
    }
  } else {
    s = s.replace(/[/?#].*$/, "") // strip any path on bare hosts
    if (!s.includes("/")) s = s.replace(/:\d+$/, "") // strip :port (CIDR has "/" and is handled above)
  }
  return s.replace(/\.$/, "")
}

function ipv4ToInt(ip: string): number | null {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return null
  const o = m.slice(1).map(Number)
  if (o.some((n) => n > 255)) return null
  return ((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]
}

function cidrContains(cidr: string, ip: string): boolean {
  const [base, bitsRaw] = cidr.split("/")
  const bits = Number(bitsRaw)
  const b = ipv4ToInt(base)
  const t = ipv4ToInt(ip)
  if (b === null || t === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (b & mask) >>> 0 === (t & mask) >>> 0
}

function entryMatches(entry: string, target: string): boolean {
  if (entry.includes("/") && /^\d/.test(entry)) return cidrContains(entry, target)
  const e = normalizeAsset(entry)
  if (!e) return false
  if (e.startsWith("*.")) {
    const apex = e.slice(2)
    return Boolean(apex) && target.endsWith("." + apex) && target.length > apex.length + 1
  }
  return e === target
}

/** True when `target` is in scope: matched by an include entry and by no "!" exclusion. */
export function inScope(scope: string[], target: string): boolean {
  const t = normalizeAsset(target)
  if (!t) return false
  const raw = scope.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean)
  const excludes = raw.filter((s) => s.startsWith("!")).map((s) => s.slice(1).trim())
  const includes = raw.filter((s) => !s.startsWith("!"))
  if (excludes.some((e) => entryMatches(e, t))) return false
  return includes.some((e) => entryMatches(e, t))
}

export function partitionTargets(scope: string[], targets: string[]): { inScope: string[]; outOfScope: string[] } {
  const res = { inScope: [] as string[], outOfScope: [] as string[] }
  for (const t of targets) (inScope(scope, t) ? res.inScope : res.outOfScope).push(t)
  return res
}
