import Link from "next/link"
import { HubModuleShell } from "@/components/layout/hub-module-shell"
import { iaSection } from "@/lib/aurora/ia"

/** Section landing page: every module in the section (sidebar shows only the primary ones). Links only, no data. */
export function SectionIndex({ id, subtitle }: { id: string; subtitle: string }) {
  const s = iaSection(id)
  if (!s) return null
  const links = s.links.filter((l) => l.href !== s.href)
  return (
    <HubModuleShell title={s.title.toUpperCase()} subtitle={subtitle}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="block border border-white/25 p-4 transition-colors hover:border-white">
            <div className="font-mono text-sm uppercase tracking-widest">{l.title}</div>
            <div className="mt-1 font-mono text-[11px] text-white/50">{l.href}</div>
          </Link>
        ))}
      </div>
    </HubModuleShell>
  )
}
