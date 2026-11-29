import type React from "react"
import { TechPanel } from "@/components/ui/tech-panel"

/**
 * Intelligence section wrapper. Pages that render their own hub chrome (HubModuleShell → .hub-shell) get the full
 * viewport like every other hub module; legacy pages without the shell keep the centered container + banner.
 */
export default function IntelligenceLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="group/intel container mx-auto p-4 has-[.hub-shell]:max-w-none has-[.hub-shell]:p-0">
      <TechPanel className="mb-4 p-2 flex items-center group-has-[.hub-shell]/intel:hidden">
        <div className="flex items-center space-x-2">
          <div className="h-3 w-3 rounded-full bg-green-500 animate-pulse"></div>
          <span className="text-xs text-green-400">BLACKFRAME INTELLIGENCE</span>
        </div>
        <div className="ml-auto text-xs text-gray-400">CLASSIFICATION: TOP SECRET // NOFORN</div>
      </TechPanel>
      {children}
    </div>
  )
}
