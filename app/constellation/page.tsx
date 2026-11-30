import type { Metadata } from "next"
import { HubModuleShell } from "@/components/layout/hub-module-shell"
import { Constellation3D } from "@/components/constellation/Constellation3D"
import { ConstellationPanelClient } from "@/components/constellation/ConstellationPanelClient"

/** /constellation — 3D constellation tracker (companion anchors over the 7×7 lattice) + task constellations. */
export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Constellation — Singular/ty Command Hub" }

export default function ConstellationPage() {
  return (
    <HubModuleShell title="Constellation" mainClassName="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
      <Constellation3D />
      <ConstellationPanelClient />
    </HubModuleShell>
  )
}
