import { HubModuleShell } from "@/components/layout/hub-module-shell"
import { SkillPackToggle } from "@/components/hub-skills/skill-pack-toggle"

export const dynamic = "force-dynamic"

export default function AiSkillsPage() {
  return (
    <HubModuleShell
      title="EchoNexus Signal Lock"
      subtitle="AI Hub skill pack — canonical id aurora-signal-lock; alias echonexus-signal-lock. SKILL.md is loaded verbatim and is off by default."
    >
      <SkillPackToggle />
    </HubModuleShell>
  )
}
