import { notFound } from "next/navigation"
import { BookOpen } from "lucide-react"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { DocsShell } from "@/components/docs/docs-shell"
import { buildHubDocNav, getHubDoc, loadHubDocs } from "@/lib/docs/load-hub-docs"
import { renderMarkdown } from "@/lib/docs/markdown"
import "../docs.css"

type PageProps = {
  params: Promise<{ slug?: string[] }>
}

export function generateStaticParams() {
  return loadHubDocs().map((doc) => ({
    slug: doc.slug === "index" ? [] : doc.slug.split("/"),
  }))
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params
  const doc = getHubDoc(slug?.join("/"))
  if (!doc) return { title: "Documentation — Singular/ty Command Hub" }
  return { title: `${doc.title} — Documentation — Singular/ty Command Hub` }
}

export default async function DocsPage({ params }: PageProps) {
  const { slug } = await params
  const doc = getHubDoc(slug?.join("/"))
  if (!doc) notFound()
  const sections = buildHubDocNav()
  const html = renderMarkdown(doc.body)

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="DOCUMENTATION" />
        <main className="hub-shell-scroll ghost-grid-bg min-h-0 flex-1 overflow-auto p-4 docs-page">
          <div className="mb-3 hidden items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[color:var(--ghost-dim)] sm:flex">
            <BookOpen size={13} /> Command Hub docs
          </div>
          <DocsShell
            sections={sections}
            activeSlug={doc.slug}
            title={doc.title}
            status={doc.status}
            summary={doc.summary}
            html={html}
          />
        </main>
      </div>
    </div>
  )
}
