/**
 * Browser helper for N6 scoped credentials. The mint / approver tokens are asked for when an
 * action needs them and kept in sessionStorage for this tab only (cleared when it closes).
 * They are sent only on the request that needs them, never attached globally.
 */
export type ScopedKind = "mint" | "approve"
const KEY: Record<ScopedKind, string> = { mint: "hub-mint-token", approve: "hub-approver-token" }
const LABEL: Record<ScopedKind, string> = { mint: "HUB_MINT_TOKEN (Commander mint)", approve: "HUB_APPROVER_TOKEN (approver)" }

export function getScopedToken(kind: ScopedKind): string | null {
  if (typeof window === "undefined") return null
  let t = ""
  try {
    t = window.sessionStorage.getItem(KEY[kind]) || ""
  } catch {
    t = ""
  }
  if (!t) {
    t = (window.prompt(`This action needs ${LABEL[kind]}. It stays in this tab only.`) || "").trim()
    if (t) {
      try {
        window.sessionStorage.setItem(KEY[kind], t)
      } catch {
        /* memory only */
      }
    }
  }
  return t || null
}

export function forgetScopedToken(kind: ScopedKind): void {
  try {
    window.sessionStorage.removeItem(KEY[kind])
  } catch {
    /* ignore */
  }
}

/** JSON headers carrying the scoped token instead of the hub token. */
export function scopedHeaders(kind: ScopedKind): Record<string, string> | null {
  const t = getScopedToken(kind)
  return t ? { "content-type": "application/json", authorization: `Bearer ${t}` } : null
}
