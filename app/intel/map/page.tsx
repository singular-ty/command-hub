/**
 * AURORA BLACK canonical page: Maps. Consolidates /intelligence/map, /intelligence/kepler, /intelligence/hunter, /intelligence/erd
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_map from "./_views/map"
import View_kepler from "./_views/kepler"
import View_hunter from "./_views/hunter"
import View_erd from "./_views/erd"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "map", label: "Map View", from: "/intelligence/map", View: View_map },
  { id: "kepler", label: "Kepler Map", from: "/intelligence/kepler", View: View_kepler },
  { id: "hunter", label: "Hunter", from: "/intelligence/hunter", View: View_hunter },
  { id: "erd", label: "ERD", from: "/intelligence/erd", View: View_erd },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/intel/map" title="Maps" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
