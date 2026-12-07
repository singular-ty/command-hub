/**
 * AURORA BLACK canonical page: Signals. Consolidates /intelligence/sigint, /intelligence/signal
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_sigint from "./_views/sigint"
import View_signal from "./_views/signal"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "sigint", label: "SIGINT Console", from: "/intelligence/sigint", View: View_sigint },
  { id: "signal", label: "Signal Analysis", from: "/intelligence/signal", View: View_signal },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/intel/signals" title="Signals" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
