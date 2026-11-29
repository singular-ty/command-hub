import { DOC_STATUSES, type DocStatus, type HubDocFrontmatter } from "./types"

export function isDocStatus(value: string): value is DocStatus {
  return (DOC_STATUSES as readonly string[]).includes(value)
}

export function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, "")
  if (!text.startsWith("---")) {
    return { data: {}, body: text }
  }
  const end = text.indexOf("\n---", 3)
  if (end === -1) return { data: {}, body: text }
  const block = text.slice(3, end).replace(/^\n/, "")
  const body = text.slice(end + 4).replace(/^\n/, "")
  const data: Record<string, string> = {}
  for (const line of block.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const colon = trimmed.indexOf(":")
    if (colon === -1) continue
    const key = trimmed.slice(0, colon).trim()
    let value = trimmed.slice(colon + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    data[key] = value
  }
  return { data, body }
}

export function frontmatterToMeta(data: Record<string, string>, fallbackSlug: string): HubDocFrontmatter {
  const statusRaw = (data.status || "PLANNED").trim()
  if (!isDocStatus(statusRaw)) {
    throw new Error(`Invalid docs status "${statusRaw}" on ${fallbackSlug}`)
  }
  const sectionOrder = Number.parseInt(data.sectionOrder || "99", 10)
  const order = Number.parseInt(data.order || "99", 10)
  if (!data.title?.trim()) throw new Error(`Missing title in docs frontmatter for ${fallbackSlug}`)
  return {
    title: data.title.trim(),
    slug: (data.slug || fallbackSlug).trim().replace(/^\/+|\/+$/g, "") || "index",
    section: (data.section || "Other").trim(),
    sectionOrder: Number.isFinite(sectionOrder) ? sectionOrder : 99,
    order: Number.isFinite(order) ? order : 99,
    status: statusRaw,
    href: data.href?.trim() || undefined,
    summary: data.summary?.trim() || undefined,
  }
}
