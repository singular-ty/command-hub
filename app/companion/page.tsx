import type { Metadata } from "next"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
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
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="Companion AI" />
        <main className="p-3">
          <CompanionChat />
        </main>
      </div>
    </div>
  )
}
