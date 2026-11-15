/**
 * Live data bindings for Venice character packs.
 *
 *   ghostlight → Ghostlight Vault HTTP client (lib/vault/client): health, stats, message search
 *   twin       → operator-twin local index (lib/ai/operator-twin): status, retrieval
 *
 * A bound pack is only "live" when its source answers right now. Otherwise the
 * status says `unavailable` and names what it needs (service, token, index).
 * Nothing here is cached or invented.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { vaultHealth, vaultSearch, vaultStats, vaultBaseUrl } from "@/lib/vault/client"
import { getTwinStatus, searchTwin } from "@/lib/ai/operator-twin"

export type PackBinding = "ghostlight-vault" | "operator-twin"
export const PACK_BINDINGS: PackBinding[] = ["ghostlight-vault", "operator-twin"]

export function isPackBinding(x: unknown): x is PackBinding {
  return typeof x === "string" && (PACK_BINDINGS as string[]).includes(x)
}

export interface BindingStatus {
  binding: PackBinding
  state: "live" | "unavailable"
  needs: string | null
  detail: string
  /** Real counts from the source when live. */
  counts: Record<string, number>
  checkedAt: string
}

export interface PackQueryHit {
  title: string
  excerpt: string
  source: string
  score: number | null
  when: string | null
}

export interface PackQueryResult {
  ok: boolean
  binding: PackBinding
  query: string
  hits: PackQueryHit[]
  needs: string | null
  detail: string
}

function tokenNeeds(reason: string): string {
  return /token/i.test(reason)
    ? "GHOSTLIGHT_VAULT_TOKEN (or GHOSTLIGHT_MCP_TOKEN) accepted by the vault"
    : /timed out/i.test(reason)
      ? `a Ghostlight Vault at ${vaultBaseUrl()} that answers within 12 s (it timed out)`
      : `a running Ghostlight Vault at GHOSTLIGHT_VAULT_URL (now ${vaultBaseUrl()})`
}

export async function bindingStatus(binding: PackBinding): Promise<BindingStatus> {
  const checkedAt = new Date().toISOString()
  if (binding === "ghostlight-vault") {
    const health = await vaultHealth()
    if (!health.ok || !health.live) {
      const reason = health.ok ? "vault not live" : health.reason
      return { binding, state: "unavailable", needs: tokenNeeds(reason), detail: reason, counts: {}, checkedAt }
    }
    const stats = await vaultStats()
    if (!stats.ok) {
      return { binding, state: "unavailable", needs: tokenNeeds(stats.reason), detail: `vault is up but stats failed: ${stats.reason}`, counts: {}, checkedAt }
    }
    const counts: Record<string, number> = {}
    if (typeof stats.conversations === "number") counts.conversations = stats.conversations
    if (typeof stats.messages_fts === "number") counts.messages = stats.messages_fts
    return { binding, state: "live", needs: null, detail: `vault ready=${health.ready}`, counts, checkedAt }
  }
  const s = getTwinStatus()
  if (!s.indexed) {
    const roots = s.vaultRoots.filter((v) => v.exists).length
    return {
      binding,
      state: "unavailable",
      needs: "a built Twin index — POST /api/ai/twin {action:\"refresh\"} with vault roots under HUB_VAULT_BASE",
      detail: `index not built; ${roots}/${s.vaultRoots.length} vault roots exist`,
      counts: { vaultRootsPresent: roots },
      checkedAt,
    }
  }
  return {
    binding,
    state: "live",
    needs: null,
    detail: `index built ${s.meta?.builtAt ?? "?"}`,
    counts: { docs: s.meta?.docs ?? 0, chunks: s.meta?.chunks ?? 0 },
    checkedAt,
  }
}

export async function queryBinding(binding: PackBinding, query: string, limit = 8): Promise<PackQueryResult> {
  const q = (query || "").trim().slice(0, 200)
  if (!q) return { ok: false, binding, query: q, hits: [], needs: null, detail: "query is required" }
  if (binding === "ghostlight-vault") {
    const r = await vaultSearch({ query: q, limit })
    if (!r.ok) return { ok: false, binding, query: q, hits: [], needs: tokenNeeds(r.reason), detail: r.reason }
    return {
      ok: true,
      binding,
      query: q,
      hits: r.hits.map((h) => ({
        title: h.title || h.conversation_id,
        excerpt: h.snip,
        source: `ghostlight:${h.profile || "vault"}/${h.conversation_id}${h.role ? ` (${h.role})` : ""}`,
        score: null,
        when: h.create_time,
      })),
      needs: null,
      detail: `${r.hits.length} hit(s) via ${r.backend || "vault search"}`,
    }
  }
  const s = getTwinStatus()
  if (!s.indexed) {
    const st = await bindingStatus("operator-twin")
    return { ok: false, binding, query: q, hits: [], needs: st.needs, detail: st.detail }
  }
  const hits = searchTwin(q, limit)
  return {
    ok: true,
    binding,
    query: q,
    hits: hits.map((h) => ({ title: h.title, excerpt: h.excerpt, source: `twin:${h.vault}/${h.path}`, score: Number(h.score.toFixed(2)), when: null })),
    needs: null,
    detail: `${hits.length} hit(s) from ${s.meta?.chunks ?? 0} chunks (lexical)`,
  }
}
