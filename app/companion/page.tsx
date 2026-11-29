import type { Metadata } from "next"
import { HubModuleShell } from "@/components/layout/hub-module-shell"
import { CompanionChat } from "@/components/companion-ai/CompanionChat"

/**
 * /companion — the hub's local AI twin. Opens straight into chat (config pre-filled server-side).
 * The phone Device Bridge family moved to /device-bridge-mobile (old /companion/* sub-paths redirect).
 */
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Companion AI — Singular/ty Command Hub",
  description: "Chat with the hub's local AI twin: abliterated local model, Harmonic Resonance brain, encrypted glyph memory, gated hub capabilities.",
}

export default function CompanionPage() {
  return (
    <HubModuleShell title="Companion AI" mainClassName="flex min-h-0 flex-col overflow-hidden p-3">
      <CompanionChat />
    </HubModuleShell>
  )
}
