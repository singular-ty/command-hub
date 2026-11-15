/**
 * Assemble NEX context from the brain-hemisphere pool and Ghostlight Vault
 * when those sources are actually available. Missing sources are labeled
 * unavailable — never filled with invented memory.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { MultiDimPool, normalizeQuery } from "@/lib/brain-hemisphere/pool"
import { localEmbed, LOCAL_EMBEDDER_ID } from "@/lib/brain-hemisphere/embedder"
import { defaultPoolPath, readPoolFile } from "@/lib/brain-hemisphere/store"
import { vaultHealth, vaultSearch } from "@/lib/vault/client"
import type { NexContext, NexContextSource } from "./types"

export interface ContextHooks {
  poolPath?: string
  pool?: MultiDimPool
  vaultSearchFn?: typeof vaultSearch
  vaultHealthFn?: typeof vaultHealth
  now?: () => number
}

function excerptOf(s: { id?: string; query?: string; answer?: string; lesson?: string; glyph?: string }, score?: number) {
  const text = [s.glyph, s.query, s.answer || s.lesson].filter(Boolean).join(" — ").trim()
  return { id: s.id, text: text.slice(0, 400), score }
}

export async function assembleNexContext(query: string, hooks: ContextHooks = {}): Promise<NexContext> {
  const sources: NexContextSource[] = []

  try {
    const pool = hooks.pool ?? (() => {
      const file = readPoolFile(hooks.poolPath || defaultPoolPath())
      if (!file) return null
      const p = new MultiDimPool()
      p.load(file.symbols)
      return p
    })()
    if (!pool || pool.size() === 0) {
      sources.push({
        id: "brain-hemisphere",
        available: false,
        note: pool ? "brain-hemisphere pool is empty" : "brain-hemisphere pool file not found",
        excerpts: [],
      })
    } else {
      const exact = pool.exactQuery(query)
      const semantic = pool.semanticLookup(localEmbed(normalizeQuery(query) || query), LOCAL_EMBEDDER_ID, 0.35)
      const excerpts = []
      if (exact) excerpts.push(excerptOf(exact, 1))
      if (semantic && semantic.symbol.id !== exact?.id) excerpts.push(excerptOf(semantic.symbol, semantic.similarity))
      sources.push({
        id: "brain-hemisphere",
        available: true,
        note: `pool size ${pool.size()}; ${excerpts.length} excerpt(s)`,
        excerpts,
      })
    }
  } catch (err) {
    sources.push({
      id: "brain-hemisphere",
      available: false,
      note: `brain-hemisphere unavailable: ${err instanceof Error ? err.message : String(err)}`,
      excerpts: [],
    })
  }

  try {
    const healthFn = hooks.vaultHealthFn ?? vaultHealth
    const searchFn = hooks.vaultSearchFn ?? vaultSearch
    const health = await healthFn()
    if (!health.ok) {
      sources.push({
        id: "ghostlight-vault",
        available: false,
        note: `vault not reachable: ${('reason' in health && health.reason) || "health check failed"}`,
        excerpts: [],
      })
    } else {
      const result = await searchFn({ query, limit: 5 })
      if (!result.ok) {
        sources.push({
          id: "ghostlight-vault",
          available: false,
          note: `vault search failed: ${('reason' in result && result.reason) || "unknown"}`,
          excerpts: [],
        })
      } else {
        const hits = result.hits || []
        sources.push({
          id: "ghostlight-vault",
          available: true,
          note: `vault search returned ${result.count ?? hits.length} hit(s)`,
          excerpts: hits.slice(0, 5).map((h) => ({
            id: h.conversation_id,
            text: [h.title, h.snip].filter(Boolean).join(" — ").slice(0, 400),
          })),
        })
      }
    }
  } catch (err) {
    sources.push({
      id: "ghostlight-vault",
      available: false,
      note: `vault unavailable: ${err instanceof Error ? err.message : String(err)}`,
      excerpts: [],
    })
  }

  const lines: string[] = []
  for (const s of sources) {
    if (!s.available) {
      lines.push(`[${s.id}] unavailable — ${s.note}`)
      continue
    }
    if (s.excerpts.length === 0) {
      lines.push(`[${s.id}] available, no excerpts for this query (${s.note})`)
      continue
    }
    lines.push(`[${s.id}] ${s.note}`)
    for (const ex of s.excerpts) lines.push(`- ${ex.text}`)
  }

  return {
    assembledAt: hooks.now ? hooks.now() : Date.now(),
    sources,
    promptBlock: lines.join("\n"),
  }
}
