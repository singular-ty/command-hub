/**
 * Pure helpers for the Obsidian vault page. Everything is derived from real vault files
 * returned by /api/live/vault — tags and [[wikilinks]] are parsed from the note body.
 */

export interface VaultItem {
  name: string
  rel: string
  type: "directory" | "file"
  size?: number
  modified: string
}

const NOTE_EXT = /\.(md|mdx|markdown|txt)$/i

export function vaultNotes(items: readonly VaultItem[]): VaultItem[] {
  return items
    .filter((i) => i.type === "file" && NOTE_EXT.test(i.name))
    .sort((a, b) => (b.modified || "").localeCompare(a.modified || ""))
}

export function noteTitle(item: Pick<VaultItem, "name">): string {
  return item.name.replace(NOTE_EXT, "")
}

/** #tags in the body (not headings, not inside URLs/anchors) plus YAML `tags:` frontmatter. */
export function extractTags(content: string): string[] {
  const tags = new Set<string>()
  const fm = /^---\n([\s\S]*?)\n---/.exec(content)
  if (fm) {
    const inline = /^tags:\s*\[([^\]]*)\]/m.exec(fm[1])
    if (inline) inline[1].split(",").forEach((t) => t.trim() && tags.add(t.trim().replace(/^#/, "").replace(/^["']|["']$/g, "")))
    const block = /^tags:\s*\n((?:\s*-\s*.+\n?)+)/m.exec(fm[1])
    if (block) block[1].split("\n").forEach((l) => {
      const m = /^\s*-\s*(.+)$/.exec(l)
      if (m) tags.add(m[1].trim().replace(/^#/, "").replace(/^["']|["']$/g, ""))
    })
  }
  const body = fm ? content.slice(fm[0].length) : content
  for (const m of body.matchAll(/(^|[\s(])#([A-Za-z][\w/-]{0,63})/g)) tags.add(m[2])
  return [...tags]
}

/** [[Wiki Links]] / [[Target|alias]] / [[Target#heading]] → unique targets in order. */
export function extractWikiLinks(content: string): string[] {
  const out: string[] = []
  for (const m of content.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const t = m[1].trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

export function filterNotes(items: readonly VaultItem[], query: string): VaultItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...items]
  return items.filter((i) => i.rel.toLowerCase().includes(q))
}

export function formatNoteSize(bytes: number | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
