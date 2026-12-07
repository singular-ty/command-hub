/**
 * AURORA BLACK canonical page: OSINT. Consolidates /intelligence/osint, /intelligence/shodan, /offsec/osint, /offsec/osint-enrich, /offsec/iky
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_osint from "./_views/osint"
import View_shodan from "./_views/shodan"
import View_suite from "./_views/suite"
import View_enrich from "./_views/enrich"
import View_iky from "./_views/iky"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "osint", label: "OSINT Dashboard", from: "/intelligence/osint", View: View_osint },
  { id: "shodan", label: "Shodan", from: "/intelligence/shodan", View: View_shodan },
  { id: "suite", label: "OSINT Suite", from: "/offsec/osint", View: View_suite },
  { id: "enrich", label: "OSINT Enrich", from: "/offsec/osint-enrich", View: View_enrich },
  { id: "iky", label: "iKy OSINT", from: "/offsec/iky", View: View_iky },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/intel/osint" title="OSINT" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
