"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Search } from "lucide-react"
import { StatusBadge } from "@/components/docs/status-badge"
import { docHref } from "@/lib/docs/load-hub-docs"
import type { DocStatus, HubDocSection } from "@/lib/docs/types"

type Props = {
  sections: HubDocSection[]
  activeSlug: string
  title: string
  status: DocStatus
  summary?: string
  html: string
}

export function DocsShell({ sections, activeSlug, title, status, summary, html }: Props) {
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return sections
    return sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          `${item.title} ${item.summary ?? ""} ${item.text} ${item.status}`.toLowerCase().includes(q),
        ),
      }))
      .filter((section) => section.items.length > 0)
  }, [sections, q])

  return (
    <div className="docs-layout">
      <aside className="docs-nav ghost-glass">
        <label className="docs-search">
          <Search size={14} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documentation"
            aria-label="Search documentation"
          />
        </label>
        <nav aria-label="Documentation">
          {filtered.length === 0 ? (
            <p className="docs-empty">No matching pages.</p>
          ) : (
            filtered.map((section) => (
              <div key={section.title} className="docs-nav-section">
                <div className="docs-nav-heading">{section.title}</div>
                <ul>
                  {section.items.map((item) => {
                    const href = docHref(item.slug)
                    const active = item.slug === activeSlug
                    return (
                      <li key={item.slug}>
                        <Link href={href} className={active ? "docs-nav-link is-active" : "docs-nav-link"}>
                          <span>{item.title}</span>
                          <StatusBadge status={item.status} />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))
          )}
        </nav>
      </aside>
      <article className="docs-article ghost-glass ghost-brackets">
        <header className="docs-article-head">
          <div className="docs-kicker">Documentation</div>
          <div className="docs-title-row">
            <h1>{title}</h1>
            <StatusBadge status={status} />
          </div>
          {summary ? <p className="docs-summary">{summary}</p> : null}
        </header>
        <div className="docs-prose" dangerouslySetInnerHTML={{ __html: html }} />
        <footer className="docs-credit">
          Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
        </footer>
      </article>
    </div>
  )
}
