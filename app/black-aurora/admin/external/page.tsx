"use client"

/**
 * Invites & Pods → External drop. Same approver gate as /black-aurora/admin (HUB_APPROVER_TOKEN,
 * held in this tab's sessionStorage under the same key). Mints invites on the Vercel drop site.
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ScanlineOverlay } from "@/components/aurora/scanline-overlay"
import { ClassificationHeader } from "@/components/aurora/classification-header"
import { TimestampFooter } from "@/components/aurora/timestamp-footer"
import { GlitchText } from "@/components/aurora/glitch-text"
import { ExternalDropPanel } from "@/components/black-aurora/external-drop-panel"

const KEY = "hub-approver-token"
const field = "w-full bg-black border border-white/30 px-3 py-2 font-mono text-sm text-white focus:border-white focus:outline-none rounded-none"

export default function BlackAuroraExternalAdminPage() {
  const [token, setToken] = useState("")

  useEffect(() => {
    try {
      setToken(sessionStorage.getItem(KEY) || "")
    } catch {
      /* memory only */
    }
  }, [])

  const saveToken = (v: string) => {
    setToken(v)
    try {
      sessionStorage.setItem(KEY, v)
    } catch {
      /* memory only */
    }
  }

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  return (
    <main className="min-h-screen bg-black flex flex-col ba-no-print">
      <ScanlineOverlay intensity="light" />
      <ClassificationHeader level="SECRET" />
      <div className="flex-1 p-6 md:p-10 max-w-5xl mx-auto w-full space-y-8">
        <div className="text-center space-y-2">
          <GlitchText text="AURORA BLACK" className="text-2xl tracking-[0.3em] text-white" intensity="low" />
          <p className="font-mono text-xs tracking-[0.2em] text-white/40">EXTERNAL INVITES // APPROVER ONLY</p>
          <p className="font-mono text-xs text-white/30">
            <Link href="/black-aurora/admin" className="underline underline-offset-4">local invites &amp; pods</Link>
          </p>
        </div>
        <section className="border border-white/30 p-4 space-y-3">
          <p className="font-mono text-xs tracking-widest text-white/50">APPROVER AUTH</p>
          <input type="password" autoComplete="off" value={token} onChange={(e) => saveToken(e.target.value)} placeholder="HUB_APPROVER_TOKEN" className={field} />
        </section>
        <ExternalDropPanel headers={headers} />
      </div>
      <TimestampFooter />
    </main>
  )
}
