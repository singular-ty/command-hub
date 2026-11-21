import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { ThreatAnalysis } from "@/components/dashboard/threat-analysis"
import { Window } from "@/components/ui/window"
import { ThreatIcon } from "@/components/ui/icons"
import { GridItem, GridLayout } from "@/components/ui/grid-layout"
import { TechPanel } from "@/components/ui/tech-panel"
import { TypographyHeading2, TypographyMono } from "@/components/ui/typography"
import { TechButton } from "@/components/ui/tech-button"

export default function ThreatAnalysisPage() {
  return (
    <div className="hub-shell flex bg-dark-base text-dark-800 dot-bg">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="THREAT ANALYSIS" />
        <main className="hub-shell-scroll p-6">
          <Window
            title="THREAT ASSESSMENT"
            icon={<ThreatIcon size={16} />}
            variant="glass"
            size="full"
            className="mb-6"
          >
            <GridLayout className="gap-6">
              <GridItem colSpan={3}>
                <TechPanel cornerAccent borderAccent>
                  <div className="flex items-center justify-between mb-4">
                    <TypographyHeading2>Active Threat Analysis</TypographyHeading2>
                    <div className="flex items-center space-x-2">
                      <TypographyMono>LIVE IDS EVENTS</TypographyMono>
                    </div>
                  </div>
                  <ThreatAnalysis />
                </TechPanel>
              </GridItem>
              <GridItem colSpan={1}>
                <TechPanel cornerAccent borderAccent>
                  <TypographyHeading2 className="mb-4">Threat Response</TypographyHeading2>
                  <div className="space-y-3">
                    <p className="text-xs text-dark-600">
                      Not built: there is no scanner, signature feed or quarantine controller behind these actions.
                    </p>
                    <TechButton className="w-full" cornerAccent disabled title="Not built">
                      INITIATE SCAN (NOT BUILT)
                    </TechButton>
                    <TechButton className="w-full" cornerAccent disabled title="Not built">
                      UPDATE SIGNATURES (NOT BUILT)
                    </TechButton>
                    <TechButton className="w-full" cornerAccent variant="danger" disabled title="Not built">
                      QUARANTINE THREATS (NOT BUILT)
                    </TechButton>
                  </div>
                </TechPanel>
              </GridItem>
            </GridLayout>
          </Window>
        </main>
      </div>
    </div>
  )
}
