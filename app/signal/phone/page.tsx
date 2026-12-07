/**
 * AURORA BLACK canonical page: Phone. Consolidates /phone-suite, /graphene-bridge, /offsec/phone, /offsec/android-lab, /phone-voice
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import Link from "next/link"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_suite from "./_views/suite"
import View_graphene from "./_views/graphene"
import View_offsec from "./_views/offsec"
import View_android from "./_views/android"
import View_voice from "./_views/voice"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "suite", label: "Phone Suite", from: "/phone-suite", View: View_suite },
  { id: "graphene", label: "Graphene Bridge", from: "/graphene-bridge", View: View_graphene },
  { id: "offsec", label: "Off-Sec Phone", from: "/offsec/phone", View: View_offsec },
  { id: "android", label: "Android Lab", from: "/offsec/android-lab", View: View_android },
  { id: "voice", label: "Phone Voice", from: "/phone-voice", View: View_voice },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <div className="shrink-0 border-b border-white/20 bg-black py-1 pl-14 pr-3 md:pl-[calc(min(16rem,85vw)+0.75rem)] font-mono text-[11px] uppercase tracking-widest text-white/60">
        Phone tools home · Device Bridge PWA stays at{" "}
        <Link href="/device-bridge-mobile" className="text-white underline decoration-white/30 hover:decoration-white">/device-bridge-mobile</Link>
      </div>
      <SectionTabs base="/signal/phone" title="Phone" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
