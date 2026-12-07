/**
 * AURORA BLACK canonical page: Tests. Consolidates /test-harness, /integration-tests, /ai-autonomy-tests
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_harness from "./_views/harness"
import View_integration from "./_views/integration"
import View_autonomy from "./_views/autonomy"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "harness", label: "Test Harness", from: "/test-harness", View: View_harness },
  { id: "integration", label: "Integration Tests", from: "/integration-tests", View: View_integration },
  { id: "autonomy", label: "AI Autonomy Tests", from: "/ai-autonomy-tests", View: View_autonomy },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/dev/tests" title="Tests" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
