/**
 * AURORA BLACK canonical page: Compute. Consolidates /compute, /sigpod, /signalframe/compute, /compute-pay-phone
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_pool from "./_views/pool"
import View_sigpod from "./_views/sigpod"
import View_jobs from "./_views/jobs"
import View_pay_phone from "./_views/pay-phone"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "pool", label: "Compute / AI Pool", from: "/compute", View: View_pool },
  { id: "sigpod", label: "SigPod / Fabric", from: "/sigpod", View: View_sigpod },
  { id: "jobs", label: "Job Frame", from: "/signalframe/compute", View: View_jobs },
  { id: "pay-phone", label: "Compute \u00b7 Pay \u00b7 Phone", from: "/compute-pay-phone", View: View_pay_phone },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/ops/compute" title="Compute" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
