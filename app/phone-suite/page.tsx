"use client"

import { useState } from "react"
import Link from "next/link"
import { KeyRound } from "lucide-react"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import PhoneSuite from "@/components/CommandHub/PhoneSuite"
import RealPhoneSuite from "@/components/CommandHub/modules/RealPhoneSuite"
import { useHubToken } from "@/hooks/useHubToken"
import { cn } from "@/lib/utils"

/**
 * Phone Suite. Both views drive the operator's own device through server-side adb (/api/adb/*);
 * neither uses WebUSB. Virtual devices + host scrcpy live in the Android Lab.
 */
type SuiteMode = "suite" | "control"

export default function PhoneSuitePage() {
  const [mode, setMode] = useState<SuiteMode>("suite")
  const [token, setToken] = useHubToken()

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="PHONE SUITE - GRAPHENEOS CONTROL" />
        <div className="flex flex-wrap items-center gap-2 border-b border-dark-300/40 bg-dark-100/40 px-6 py-2">
          <button
            type="button"
            onClick={() => setMode("suite")}
            className={cn(
              "rounded px-3 py-1 text-xs font-mono uppercase tracking-wide transition-colors",
              mode === "suite"
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "text-dark-600 hover:text-dark-800 border border-transparent",
            )}
          >
            Phone Suite (ADB)
          </button>
          <button
            type="button"
            onClick={() => setMode("control")}
            className={cn(
              "rounded px-3 py-1 text-xs font-mono uppercase tracking-wide transition-colors",
              mode === "control"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "text-dark-600 hover:text-dark-800 border border-transparent",
            )}
          >
            ADB Device Control
          </button>
          <Link
            href="/offsec/android-lab"
            className="rounded px-3 py-1 text-xs font-mono uppercase tracking-wide text-dark-600 hover:text-dark-800 border border-transparent"
          >
            Android Lab (AVD · scrcpy) →
          </Link>
          <span className="ml-auto text-[10px] font-mono text-dark-600">server-side adb · no WebUSB</span>
          <label className="flex items-center gap-1" title="HUB_API_TOKEN — required by the privileged /api/adb routes; kept in memory only">
            <KeyRound size={12} className="text-dark-600" />
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Hub token"
              aria-label="Hub token"
              className="h-7 w-36 bg-black/60 border border-dark-300/60 rounded-sm px-2 text-xs font-mono text-dark-800"
            />
          </label>
        </div>
        <main className="flex-1 overflow-auto">{mode === "suite" ? <PhoneSuite /> : <RealPhoneSuite />}</main>
      </div>
    </div>
  )
}
