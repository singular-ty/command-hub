/**
 * Companion AI — web search / fetch / read.
 * Search: SearXNG (SEARXNG_URL, self-hosted) first, DuckDuckGo HTML endpoint as fallback. Fetch: public URLs only
 * (assertSafeOutboundUrl blocks private/loopback targets), 1.5 MB cap, HTML reduced to text.
 */
import { assertSafeOutboundUrl } from "@/lib/security/request-guard"

export interface SearchHit {
  title: string
  url: string
  snippet: string
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ")

export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<(br|p|div|li|h[1-6]|tr)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
}

export async function webSearch(q: string, n = 8): Promise<{ ok: boolean; engine: string; hits: SearchHit[]; error?: string }> {
  const query = String(q ?? "").trim().slice(0, 300)
  if (!query) return { ok: false, engine: "none", hits: [], error: "query required" }
  const sx = process.env.SEARXNG_URL?.trim()
  if (sx) {
    try {
      const r = await fetch(`${sx.replace(/\/$/, "")}/search?format=json&q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(12000) })
      if (r.ok) {
        const j = (await r.json()) as { results?: Array<{ title: string; url: string; content?: string }> }
        const hits = (j.results ?? []).slice(0, n).map((x) => ({ title: x.title, url: x.url, snippet: (x.content ?? "").slice(0, 300) }))
        if (hits.length) return { ok: true, engine: "searxng", hits }
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) CommandHubCompanion/1.0" },
      signal: AbortSignal.timeout(15000),
    })
    const html = await r.text()
    const hits: SearchHit[] = []
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g
    let m: RegExpExecArray | null
    while ((m = re.exec(html)) && hits.length < n) {
      let url = decode(m[1])
      const u = url.match(/[?&]uddg=([^&]+)/)
      if (u) url = decodeURIComponent(u[1])
      hits.push({ title: htmlToText(m[2]), url, snippet: htmlToText(m[3] ?? "").slice(0, 300) })
    }
    return { ok: hits.length > 0, engine: "duckduckgo-html", hits, error: hits.length ? undefined : `no results (HTTP ${r.status})` }
  } catch (e) {
    return { ok: false, engine: "duckduckgo-html", hits: [], error: String((e as Error)?.name || e).slice(0, 80) }
  }
}

export async function webRead(url: string, maxChars = 9000): Promise<{ ok: boolean; url: string; title?: string; text?: string; error?: string }> {
  try {
    assertSafeOutboundUrl(url)
  } catch (e) {
    return { ok: false, url, error: `blocked: ${(e as Error).message}` }
  }
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 CommandHubCompanion/1.0" }, redirect: "follow", signal: AbortSignal.timeout(20000) })
    const buf = Buffer.from(await r.arrayBuffer()).subarray(0, 1_500_000)
    const raw = buf.toString("utf8")
    const ct = r.headers.get("content-type") ?? ""
    const title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    const text = ct.includes("html") ? htmlToText(raw) : raw
    return { ok: r.ok, url, title: title ? htmlToText(title) : undefined, text: text.slice(0, maxChars), error: r.ok ? undefined : `HTTP ${r.status}` }
  } catch (e) {
    return { ok: false, url, error: String((e as Error)?.name || e).slice(0, 80) }
  }
}
