/**
 * AURORA BLACK canonical page: Terminal. Consolidates /terminal, /terminal-dashboard, /linux-terminal, /windows-terminal, /command-prompt, /conscious-terminal, /v0-bridge-terminal
 * (each old route redirects here with ?tab=<id>; the original page lives unchanged in ./_views).
 */
import type React from "react"
import { SectionTabs } from "@/components/aurora/section-tabs"
import View_terminal from "./_views/terminal"
import View_dashboard from "./_views/dashboard"
import View_linux from "./_views/linux"
import View_windows from "./_views/windows"
import View_prompt from "./_views/prompt"
import View_conscious from "./_views/conscious"
import View_v0 from "./_views/v0"

export const dynamic = "force-dynamic"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TABS: { id: string; label: string; from: string; View: React.ComponentType<any> }[] = [
  { id: "terminal", label: "Terminal", from: "/terminal", View: View_terminal },
  { id: "dashboard", label: "Terminal Dashboard", from: "/terminal-dashboard", View: View_dashboard },
  { id: "linux", label: "Linux", from: "/linux-terminal", View: View_linux },
  { id: "windows", label: "Windows", from: "/windows-terminal", View: View_windows },
  { id: "prompt", label: "Command Prompt", from: "/command-prompt", View: View_prompt },
  { id: "conscious", label: "Conscious Terminal", from: "/conscious-terminal", View: View_conscious },
  { id: "v0", label: "v0 Bridge", from: "/v0-bridge-terminal", View: View_v0 },
]

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const want = typeof sp.tab === "string" ? sp.tab : ""
  const tab = TABS.find((t) => t.id === want) ?? TABS[0]
  const View = tab.View
  return (
    <div className="flex h-screen flex-col bg-black">
      <SectionTabs base="/dev/terminal" title="Terminal" tabs={TABS.map(({ id, label }) => ({ id, label }))} active={tab.id} />
      <div className="aurora-tabbed min-h-0 flex-1 overflow-auto">
        <View />
      </div>
    </div>
  )
}
