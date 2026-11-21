/**
 * DNS-over-HTTPS resolver (RFC 8484 JSON API, Cloudflare/Google compatible).
 * Hosts behind sandbox / fake-IP DNS proxies (198.18.0.0/15 answers, intercepted UDP/53) get
 * poisoned recon from the system resolver. DoH goes over HTTPS straight to a public recursive
 * resolver, so the answers are real. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import dns from "dns"
import type { TransformResolver } from "./transforms"

const TYPE = { A: 1, NS: 2, PTR: 12, MX: 15, TXT: 16, AAAA: 28 } as const
type RR = keyof typeof TYPE

export const DEFAULT_DOH_URL = "https://cloudflare-dns.com/dns-query"

function dnsError(code: string, host: string): Error {
  return Object.assign(new Error(`${code} ${host}`), { code })
}

/** Parse a DoH TXT `data` field: one or more quoted character-strings. */
export function parseTxtData(data: string): string[] {
  const out: string[] = []
  const re = /"((?:[^"\\]|\\.)*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(data))) out.push(m[1].replace(/\\(.)/g, "$1"))
  return out.length ? out : [data]
}

export function reverseName(ip: string): string {
  if (ip.includes(":")) {
    const parts = ip.split("::")
    const head = parts[0] ? parts[0].split(":") : []
    const tail = parts.length > 1 && parts[1] ? parts[1].split(":") : []
    const fill = parts.length > 1 ? Array(8 - head.length - tail.length).fill("0") : []
    const nibbles = [...head, ...fill, ...tail].map((g) => g.padStart(4, "0")).join("")
    return `${nibbles.split("").reverse().join(".")}.ip6.arpa`
  }
  return `${ip.split(".").reverse().join(".")}.in-addr.arpa`
}

export function createDohResolver(opts: { url?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): TransformResolver {
  const url = opts.url || DEFAULT_DOH_URL
  const f = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? 8000
  async function q(name: string, rr: RR): Promise<string[]> {
    const u = new URL(url)
    u.searchParams.set("name", name)
    u.searchParams.set("type", rr)
    const res = await f(u.toString(), { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw dnsError("ESERVFAIL", name)
    const body = (await res.json()) as { Status?: number; Answer?: Array<{ type: number; data: string }> }
    if (body.Status === 3) throw dnsError("ENOTFOUND", name)
    if (body.Status && body.Status !== 0) throw dnsError("ESERVFAIL", name)
    const ans = (body.Answer || []).filter((a) => a.type === TYPE[rr]).map((a) => a.data)
    if (!ans.length) throw dnsError("ENODATA", name)
    return ans
  }
  const strip = (s: string) => s.replace(/\.$/, "")
  return {
    resolve4: (h) => q(h, "A"),
    resolve6: (h) => q(h, "AAAA"),
    resolveNs: async (h) => (await q(h, "NS")).map(strip),
    resolveMx: async (h) =>
      (await q(h, "MX")).map((d) => {
        const [p, ex] = d.trim().split(/\s+/)
        return { priority: Number(p), exchange: strip(ex || "") }
      }),
    resolveTxt: async (h) => (await q(h, "TXT")).map(parseTxtData),
    reverse: async (ip) => (await q(reverseName(ip), "PTR")).map(strip),
  }
}

/** `INTEL_GRAPH_DNS_MODE=system` uses the host resolver; default is DoH (`INTEL_GRAPH_DOH_URL`). */
export function defaultResolver(fetchImpl?: typeof fetch): { resolver: TransformResolver; mode: "doh" | "system" } {
  if ((process.env.INTEL_GRAPH_DNS_MODE || "").trim().toLowerCase() === "system") {
    return { resolver: dns.promises as unknown as TransformResolver, mode: "system" }
  }
  return { resolver: createDohResolver({ url: process.env.INTEL_GRAPH_DOH_URL?.trim() || undefined, fetchImpl }), mode: "doh" }
}

/** RFC 2544 benchmarking range — handed out by fake-IP DNS proxies, never a real public answer. */
export function isFakeIp(ip: string): boolean {
  const m = /^198\.(18|19)\./.exec(ip)
  return Boolean(m)
}
