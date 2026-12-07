/**
 * AURORA BLACK canonical page: Voice. Consolidates /voice, /phone-voice, /ai-caller, /handsfree
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { permanentRedirect } from "next/navigation"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_bus from "./_views/bus"
import View_caller from "./_views/caller"
import View_handsfree from "./_views/handsfree"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "bus", label: "Voice Bus", from: "/voice", View: View_bus },
  { id: "caller", label: "AI Caller", from: "/ai-caller", View: View_caller },
  { id: "handsfree", label: "Hands-free", from: "/handsfree", View: View_handsfree },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  if (want === "phone") permanentRedirect("/signal/phone?tab=voice")
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/ai/voice" title="Voice" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
