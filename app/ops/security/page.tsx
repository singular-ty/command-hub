/**
 * AURORA BLACK canonical page: Security. Consolidates /network-security, /threat-analysis, /audit, /self-healing
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_network from "./_views/network"
import View_threats from "./_views/threats"
import View_audit from "./_views/audit"
import View_healing from "./_views/healing"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "network", label: "Network Security", from: "/network-security", View: View_network },
  { id: "threats", label: "Threat Analysis", from: "/threat-analysis", View: View_threats },
  { id: "audit", label: "Audit", from: "/audit", View: View_audit },
  { id: "healing", label: "Self-Healing", from: "/self-healing", View: View_healing },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/ops/security" title="Security" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
