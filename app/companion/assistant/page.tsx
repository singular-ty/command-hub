import type { Metadata } from "next"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { AssistantConsole } from "@/components/companion-assistant/AssistantConsole"
import { StackHealthIndicator } from "@/components/companion/stack-health-indicator"

/**
 * /companion/assistant — Companion Assistant Phase 1 (chat · console · browser voice · Learn Mode).
 * /companion stays the Device Bridge landing page (add-only).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Companion Assistant — Singular/ty Command Hub",
  description: "Talk to the hub by chat, console or browser voice. Commands run through NEX; Learn Mode is opt-in and stays on this box.",
}

export default function CompanionAssistantPage() {
  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="Companion Assistant" actions={<StackHealthIndicator />} />
        <main className="mx-auto max-w-6xl space-y-4 p-6">
          <AssistantConsole />
        </main>
      </div>
    </div>
  )
}
