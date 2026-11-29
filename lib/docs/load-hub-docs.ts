import fs from "fs"
import path from "path"
import { frontmatterToMeta, parseFrontmatter } from "./frontmatter"
import { markdownToSearchText } from "./markdown"
import type { HubDoc, HubDocNavItem, HubDocSection } from "./types"

export function hubDocsDir(): string {
  if (process.env.HUB_DOCS_DIR) return process.env.HUB_DOCS_DIR
  return path.join(process.cwd(), "docs", "hub")
}

export function listHubDocFiles(dir = hubDocsDir()): string[] {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(dir, name))
    .sort()
}

export function loadHubDocFile(filePath: string): HubDoc {
  const raw = fs.readFileSync(filePath, "utf8")
  const fallbackSlug = path.basename(filePath, ".md")
  const { data, body } = parseFrontmatter(raw)
  const meta = frontmatterToMeta(data, fallbackSlug)
  return { ...meta, body, sourcePath: filePath }
}

export function loadHubDocs(dir = hubDocsDir()): HubDoc[] {
  const docs = listHubDocFiles(dir).map(loadHubDocFile)
  const slugs = new Set<string>()
  for (const doc of docs) {
    if (slugs.has(doc.slug)) throw new Error(`Duplicate docs slug: ${doc.slug}`)
    slugs.add(doc.slug)
  }
  return docs.sort((a, b) => a.sectionOrder - b.sectionOrder || a.order - b.order || a.title.localeCompare(b.title))
}

export function getHubDoc(slug: string | undefined, dir = hubDocsDir()): HubDoc | null {
  const normalized = !slug || slug === "" ? "index" : slug.replace(/^\/+|\/+$/g, "")
  return loadHubDocs(dir).find((doc) => doc.slug === normalized) ?? null
}

export function toNavItem(doc: HubDoc): HubDocNavItem {
  return {
    title: doc.title,
    slug: doc.slug,
    section: doc.section,
    sectionOrder: doc.sectionOrder,
    order: doc.order,
    status: doc.status,
    summary: doc.summary,
    href: doc.href,
    text: markdownToSearchText(`${doc.title} ${doc.summary ?? ""} ${doc.body}`),
  }
}

export function buildHubDocNav(docs = loadHubDocs()): HubDocSection[] {
  const bySection = new Map<string, HubDocSection>()
  for (const doc of docs) {
    let section = bySection.get(doc.section)
    if (!section) {
      section = { title: doc.section, sectionOrder: doc.sectionOrder, items: [] }
      bySection.set(doc.section, section)
    }
    section.items.push(toNavItem(doc))
  }
  return [...bySection.values()].sort((a, b) => a.sectionOrder - b.sectionOrder || a.title.localeCompare(b.title))
}

export function docHref(slug: string): string {
  return slug === "index" ? "/docs" : `/docs/${slug}`
}
