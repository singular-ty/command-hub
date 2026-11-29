export const DOC_STATUSES = ["RUNNABLE", "PARTIAL", "PLANNED", "IN PROGRESS"] as const
export type DocStatus = (typeof DOC_STATUSES)[number]

export type HubDocFrontmatter = {
  title: string
  slug: string
  section: string
  sectionOrder: number
  order: number
  status: DocStatus
  /** Optional in-hub route this page documents. */
  href?: string
  summary?: string
}

export type HubDoc = HubDocFrontmatter & {
  body: string
  sourcePath: string
}

export type HubDocNavItem = Pick<
  HubDoc,
  "title" | "slug" | "section" | "sectionOrder" | "order" | "status" | "summary" | "href"
> & { text: string }

export type HubDocSection = {
  title: string
  sectionOrder: number
  items: HubDocNavItem[]
}
