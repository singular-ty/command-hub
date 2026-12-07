import Link from "next/link"

export type SectionTab = { id: string; label: string }

/** Tab strip for a consolidated AURORA BLACK page. Server component; tabs are plain links (?tab=<id>). */
export function SectionTabs({ base, title, tabs, active }: { base: string; title: string; tabs: SectionTab[]; active: string }) {
  return (
    <nav
      aria-label={`${title} views`}
      className="aurora-section-tabs z-40 flex shrink-0 flex-wrap items-center gap-1 border-b border-white/20 bg-black py-1 pl-14 pr-3 md:pl-[calc(min(16rem,85vw)+0.75rem)] font-mono text-[11px] uppercase tracking-widest"
    >
      <span className="mr-2 text-white/50">{title}</span>
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={`${base}?tab=${t.id}`}
          aria-current={t.id === active ? "page" : undefined}
          className={
            t.id === active
              ? "border border-white px-2 py-0.5 text-white"
              : "border border-transparent px-2 py-0.5 text-white/60 hover:border-white/40 hover:text-white"
          }
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}
