/**
 * Measured text metrics for /intelligence/messages (no noise, no canned values).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

/** Shannon entropy of the UTF-8 bytes, normalised to 0–1 (bits per byte / 8). */
export function byteEntropy(text: string): number {
  const bytes = new TextEncoder().encode(text)
  if (!bytes.length) return 0
  const counts = new Map<number, number>()
  for (const b of bytes) counts.set(b, (counts.get(b) || 0) + 1)
  let h = 0
  for (const c of counts.values()) {
    const p = c / bytes.length
    h -= p * Math.log2(p)
  }
  return Number((h / 8).toFixed(4))
}

/** Entropy of `n` consecutive chunks of the text, as 0–100 (empty chunks → 0). */
export function entropyProfile(text: string, n = 20): number[] {
  if (!text) return new Array(n).fill(0)
  const size = Math.max(1, Math.ceil(text.length / n))
  return Array.from({ length: n }, (_, i) => Math.round(byteEntropy(text.slice(i * size, (i + 1) * size)) * 100))
}

/** Escape HTML before the page's minimal markdown pass (message bodies are user content). */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}
