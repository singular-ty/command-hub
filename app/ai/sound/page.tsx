/**
 * AURORA BLACK canonical page: Sound. Consolidates /soundcheck, /music, /harmonic-calibration
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_soundcheck from "./_views/soundcheck"
import View_music from "./_views/music"
import View_calibration from "./_views/calibration"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "soundcheck", label: "SoundCheck", from: "/soundcheck", View: View_soundcheck },
  { id: "music", label: "Music / Harmonic", from: "/music", View: View_music },
  { id: "calibration", label: "Harmonic Calibration", from: "/harmonic-calibration", View: View_calibration },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/ai/sound" title="Sound" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
