"use client"

import KeplerMap from "@/components/CommandHub/legacy/KeplerMap"
import Link from "next/link"
import { HubModuleShell } from "@/components/layout/hub-module-shell"
import { BackIcon, GeoIcon } from "@/components/ui/icons"

/**
 * /intelligence/hunter — geospatial hunting surface (real GeoMap + Kepler data packs).
 * Hub chrome only: HubModuleShell (sidebar, header, ghost-grid) + ghost-glass/brackets panel, hub icon layer.
 */
export default function KeplerMapPage() {
  return (
    <HubModuleShell
      title="Kepler Geospatial"
      subtitle="Geospatial intelligence · live data packs"
      mainClassName="flex min-h-0 flex-col overflow-hidden p-3"
      contentClassName="flex min-h-0 flex-1 flex-col"
      actions={
        <Link href="/intelligence" className="ghost-btn" data-testid="back-to-intel">
          <BackIcon size={14} /> Intelligence hub
        </Link>
      }
    >
      <section className="ghost-glass ghost-brackets flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm" data-testid="hunter-panel">
        <div className="ghost-titlebar flex h-9 shrink-0 items-center gap-2 px-3">
          <GeoIcon size={16} className="text-[color:var(--ghost-dim)]" />
          <span className="hub-wireframe-title">Geospatial intelligence</span>
          <span className="ghost-label ml-auto">feodo c2 by country · natural earth</span>
        </div>
        <div className="min-h-[520px] flex-1 p-2">
          <KeplerMap height="100%" defaultPacks={["feodo-c2-by-country", "natural-earth-countries"]} />
        </div>
      </section>
    </HubModuleShell>
  )
}
