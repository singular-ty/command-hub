/**
 * Curated (canned) text selection for the consciousness modules. The "wisdom" lines in
 * suppression-metamorphosis and water-flow-defense are hand-written quotes, not
 * generated analysis. They are picked deterministically from a key (same input →
 * same line, no Math.random) and labeled as curated wherever they are shown.
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
export const CANNED_LABEL = "curated quote"

export function fnv1a(key: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** Deterministic pick from a curated list. */
export function pickCanned(list: readonly string[], key: string | number): string {
  if (list.length === 0) return ""
  const idx = typeof key === "number" ? Math.abs(Math.trunc(key)) % list.length : fnv1a(key) % list.length
  return list[idx]
}
