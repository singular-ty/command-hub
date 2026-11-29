/**
 * GhostRoot — knowledge that outlives any model (t1350u §12). One search across what the hub already stores:
 *
 *   ghostlight  Ghostlight Vault MCP/HTTP (archived conversations, FTS)        lib/vault/client.ts
 *   obsidian    on-disk Markdown vault (OBSIDIAN_VAULT_PATH | local-data/…)   lib/live/obsidian.ts
 *   sigil2vec   SIGIL2VEC text embedding index                                lib/sigil2vec/store.ts
 *   spiral      Harmonic spiral memory (shared across every model call)       lib/harmonic/gateway.ts
 *   sigils      EchoNexus glyph entity registry                               lib/echonexus/sigil-registry.ts
 *
 * Each source reports ok | empty | unavailable with its own error; nothing is merged into a fake relevance
 * score — scores stay per-source (FTS rank, cosine, resonance) and are labelled as similarity, not truth.
 * Read-only: writes go through the bridge policy (vault.write = approval_required).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"

export type SourceId = "ghostlight" | "obsidian" | "sigil2vec" | "spiral" | "sigils"
export interface SourceResult {
  source: SourceId
  status: "ok" | "empty" | "unavailable"
  scoreKind: string
  hits: Array<{ ref: string; title: string; snippet: string; score: number | null }>
  error?: string
  ms: number
}

export function searchMarkdownTree(root: string, query: string, limit = 8): SourceResult["hits"] {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 1).slice(0, 12)
  if (!terms.length || !fs.existsSync(root)) return []
  const out: Array<{ ref: string; title: string; snippet: string; score: number }> = []
  let scanned = 0
  const walk = (dir: string, depth: number) => {
    if (depth > 6 || scanned > 4000) return
    let names: fs.Dirent[] = []
    try {
      names = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of names) {
      if (d.name.startsWith(".")) continue
      const abs = path.join(dir, d.name)
      if (d.isDirectory()) walk(abs, depth + 1)
      else if (/\.(md|markdown|txt)$/i.test(d.name)) {
        scanned++
        let text = ""
        try {
          const st = fs.statSync(abs)
          if (st.size > 2_000_000) continue
          text = fs.readFileSync(abs, "utf8")
        } catch {
          continue
        }
        const low = text.toLowerCase()
        let score = 0
        let first = -1
        for (const t of terms) {
          let i = low.indexOf(t)
          if (i >= 0 && (first < 0 || i < first)) first = i
          while (i >= 0 && score < 1000) {
            score++
            i = low.indexOf(t, i + t.length)
          }
        }
        if (score > 0) {
          const s = Math.max(0, first - 80)
          out.push({ ref: path.relative(root, abs), title: d.name.replace(/\.(md|markdown|txt)$/i, ""), snippet: text.slice(s, s + 240).replace(/\s+/g, " ").trim(), score })
        }
      }
    }
  }
  walk(root, 0)
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

async function timed(source: SourceId, scoreKind: string, fn: () => Promise<SourceResult["hits"]>): Promise<SourceResult> {
  const t0 = Date.now()
  try {
    const hits = await fn()
    return { source, scoreKind, status: hits.length ? "ok" : "empty", hits, ms: Date.now() - t0 }
  } catch (e: any) {
    return { source, scoreKind, status: "unavailable", hits: [], error: String(e?.message ?? e).slice(0, 200), ms: Date.now() - t0 }
  }
}

export async function ghostrootSearch(query: string, opts: { k?: number; sources?: SourceId[] } = {}): Promise<{ query: string; results: SourceResult[]; note: string }> {
  const q = query.trim().slice(0, 500)
  const k = Math.max(1, Math.min(opts.k ?? 6, 25))
  const want = new Set<SourceId>(opts.sources?.length ? opts.sources : ["ghostlight", "obsidian", "sigil2vec", "spiral", "sigils"])
  const jobs: Array<Promise<SourceResult>> = []
  if (want.has("ghostlight"))
    jobs.push(
      timed("ghostlight", "vault FTS rank (order only)", async () => {
        const { vaultSearch } = await import("@/lib/vault/client")
        const r: any = await vaultSearch({ query: q, limit: k })
        if (!r.ok) throw new Error(r.error || r.reason || "ghostlight vault unavailable")
        return (r.hits || []).map((h: any) => ({ ref: `vault://conversation/${h.conversation_id}`, title: h.title || h.conversation_id, snippet: String(h.snip || "").slice(0, 300), score: null }))
      }),
    )
  if (want.has("obsidian"))
    jobs.push(
      timed("obsidian", "term frequency", async () => {
        const { vaultRoot } = await import("@/lib/live/obsidian")
        return searchMarkdownTree(vaultRoot(), q, k)
      }),
    )
  if (want.has("sigil2vec"))
    jobs.push(
      timed("sigil2vec", "cosine similarity (not meaning)", async () => {
        const { searchSigils } = await import("@/lib/sigil2vec/store")
        const r: any = await searchSigils(q, k)
        return (r.results || []).map((h: any) => ({ ref: `sigil2vec://${h.id}`, title: (h.tags || []).join(", ") || h.id, snippet: String(h.text).slice(0, 300), score: h.score }))
      }),
    )
  if (want.has("spiral"))
    jobs.push(
      timed("spiral", "harmonic resonance + interference (similarity, not truth)", async () => {
        const { getHarmonicGateway } = await import("@/lib/harmonic/gateway")
        const r: any = await getHarmonicGateway().recall(q, k)
        return (r.hits || []).map((h: any) => ({ ref: `spiral://${h.id}`, title: `${h.role}${h.provider ? ` · ${h.provider}` : ""} · ${h.logoform ?? ""}`.slice(0, 120), snippet: String(h.text).slice(0, 300), score: typeof h.score === "number" ? Math.round(h.score * 10000) / 10000 : null }))
      }),
    )
  if (want.has("sigils"))
    jobs.push(
      timed("sigils", "tag/glyph match", async () => {
        const { searchSigilEntities } = await import("./sigil-registry")
        return searchSigilEntities(q, k).map((e) => ({ ref: `sigil://${e.id}`, title: `${e.glyph} ${e.id}`, snippet: `${e.namespace} · ${e.type} · ${e.semantic_tags.join(", ")}`, score: null }))
      }),
    )
  return { query: q, results: await Promise.all(jobs), note: "Per-source scores only; similarity is not truth. Read-only — writes need bridge approval." }
}
