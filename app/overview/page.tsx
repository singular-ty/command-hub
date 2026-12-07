/**
 * AURORA BLACK canonical page: Command Center. Consolidates /command-hub, /hub, /dashboard
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_command from "./_views/command"
import View_singularity from "./_views/singularity"
import View_bento from "./_views/bento"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "command", label: "Command Hub", from: "/command-hub", View: View_command },
  { id: "singularity", label: "Singularity Hub", from: "/hub", View: View_singularity },
  { id: "bento", label: "Bento Dashboard", from: "/dashboard", View: View_bento },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/overview" title="Command Center" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
