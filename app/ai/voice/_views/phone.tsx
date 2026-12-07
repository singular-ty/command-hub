import type { Metadata } from "next"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { PhoneVoiceConsole } from "@/components/phone-suite/PhoneVoiceConsole"

/**
 * /phone-voice — AI phone + voice suite (marketplace add-ins: voice-pipeline, phone-line,
 * telecom-defense-pack, esim-assessor, xmr-checkout). Designed by Christian Wilford (s3v3n),
 * Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Phone · Voice — Singular/ty Command Hub",
  description: "Companion AI on the phone: Whisper STT, ElevenLabs voice, prosody tone sensing, caller memory, consent guard, telecom defense.",
}

export default function PhoneVoicePage() {
  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="Phone · Voice" />
        <main className="mx-auto max-w-6xl space-y-4 p-6">
          <PhoneVoiceConsole />
        </main>
      </div>
    </div>
  )
}
