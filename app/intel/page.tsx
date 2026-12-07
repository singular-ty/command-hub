"use client"

import Link from "next/link"
import { Header } from "@/components/layout/header"
import { TechPanel, TechPanelSection } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { TypographyHeading2, TypographyMono } from "@/components/ui/typography"
import { BarChart3 } from "lucide-react"

const modules = [
  {
    title: "CCTV Surveillance",
    route: "/intel/cctv",
    description: "Monitor security camera feeds and alerts",
  },
  {
    title: "OSINT Operations",
    route: "/intel/osint?tab=osint",
    description: "Open-source intelligence gathering and analysis",
  },
  {
    title: "Shodan Scanner",
    route: "/intel/osint?tab=shodan",
    description: "Internet-wide device and vulnerability scanning",
  },
  {
    title: "Kepler Geospatial",
    route: "/intel/map?tab=hunter",
    description: "Advanced geospatial intelligence and mapping",
  },
  {
    title: "Signal Intelligence",
    route: "/intel/signals?tab=signal",
    description: "Radio frequency monitoring and analysis",
  },
  {
    title: "Recruitment Analysis",
    route: "/intel/recruitment?tab=recruit",
    description: "Talent identification and assessment",
  },
  {
    title: "Secure Messaging",
    route: "/intel/comms?tab=secure",
    description: "Encrypted communications platform",
  },
  {
    title: "Vault Streams",
    route: "/vault/streams",
    description: "Monitor and analyze vault activity logs",
  },
]

export default function IntelligenceDashboard() {
  return (
    <div className="flex flex-col h-screen">
      <Header title="INTELLIGENCE DASHBOARD" />

      <div className="flex-1 p-6 overflow-auto">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <TechPanel className="md:col-span-2 lg:col-span-3" cornerAccent borderAccent>
            <div className="flex items-center justify-between">
              <TypographyHeading2>Intelligence Operations</TypographyHeading2>
              <div className="flex items-center space-x-2">
                <TypographyMono>Each module reports its own live status</TypographyMono>
              </div>
            </div>
            <p className="text-dark-600 mt-2">
              Select an intelligence module. Status is not shown here because this list is static; each module
              page shows what is connected and what still needs a key or device.
            </p>
            <div className="mt-4 pt-4 border-t border-dark-300/20">
              <Link href="/">
                <TechButton
                  variant="outline"
                  cornerAccent
                  glow
                  className="w-full"
                  icon={<BarChart3 className="w-4 h-4" />}
                >
                  RETURN TO MAIN INTERFACE
                </TechButton>
              </Link>
            </div>
          </TechPanel>

          {modules.map((mod, idx) => (
            <Link href={mod.route} key={idx} className="block">
              <TechPanel className="h-full transition-all hover:border-dark-400" cornerAccent>
                <TechPanelSection>
                  <div className="flex justify-between items-start mb-2">
                    <TypographyMono className="font-bold">{mod.title}</TypographyMono>
                  </div>
                  <p className="text-sm text-dark-600 mb-4">{mod.description}</p>
                  <TechButton className="w-full" cornerAccent>
                    ACCESS MODULE
                  </TechButton>
                </TechPanelSection>
              </TechPanel>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
