"use client"

/**
 * Truthful SignalFrame bus status chip. Reads GET /api/signalframe/session (secret-free).
 * LOCAL DEVELOPMENT BUS is always shown amber so an unauthenticated bus is never mistaken
 * for an authenticated one. Unknown until measured.
 */

import { useCallback, useEffect, useState } from "react"

export type BusChipState = {
  mode: "authenticated" | "local-dev" | "locked" | "unknown"
  label: string
  session: boolean
}

export function useBusMode(): [BusChipState, () => Promise<void>] {
  const [state, setState] = useState<BusChipState>({ mode: "unknown", label: "BUS UNKNOWN", session: false })
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/signalframe/session", { cache: "no-store" })
      const data = await res.json()
      if (data?.bus?.mode) setState({ mode: data.bus.mode, label: String(data.bus.label), session: Boolean(data.session) })
      else setState({ mode: "unknown", label: "BUS UNKNOWN", session: false })
    } catch {
      setState({ mode: "unknown", label: "BUS UNREACHABLE", session: false })
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return [state, refresh]
}

export function busChipText(s: BusChipState): string {
  if (s.mode === "authenticated") return s.session ? `${s.label} · SIGNED IN` : `${s.label} · SIGN-IN REQUIRED`
  return s.label
}

export function busChipTone(s: BusChipState): string {
  switch (s.mode) {
    case "local-dev":
      return "border-amber-500/60 text-amber-300"
    case "locked":
      return "border-red-500/60 text-red-300"
    case "authenticated":
      return s.session ? "border-emerald-500/50 text-emerald-300" : "border-amber-500/60 text-amber-300"
    default:
      return "border-white/20 text-white/50"
  }
}

export function BusModeChip() {
  const [state] = useBusMode()
  return (
    <span className={`ghost-chip ${busChipTone(state)}`} title="SignalFrame message bus access mode (measured from the server)">
      {busChipText(state)}
    </span>
  )
}
