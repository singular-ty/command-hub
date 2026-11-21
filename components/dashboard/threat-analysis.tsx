"use client"

import { useEffect, useState } from "react"
import { TechPanel } from "../ui/tech-panel"
import { Badge } from "../ui/badge"
import { TypographyMono, TypographySmall } from "../ui/typography"

type IdsEvent = { id: string; ts: string; severity: string; source: string; message: string; kind: string }

/** Real local IDS events from GET /api/security/ids/status. No invented threats. */
export function ThreatAnalysis() {
  const [events, setEvents] = useState<IdsEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch("/api/security/ids/status", { cache: "no-store" })
        const d = await r.json()
        if (cancelled) return
        if (!r.ok || d.ok === false) throw new Error(d.error || `HTTP ${r.status}`)
        setEvents(Array.isArray(d.events) ? d.events : [])
        setError(null)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    }
    void load()
    const t = setInterval(load, 15_000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [])

  const sev = (s: string) => (s === "critical" ? "danger" : s === "high" ? "warning" : "info")

  return (
    <TechPanel
      borderAccent
      title="Recent IDS Events"
      cornerAccent
      actions={<Badge variant={events && events.length ? "warning" : "outline"}>{events ? `${events.length} EVENTS` : "LOADING"}</Badge>}
    >
      {error && <TypographySmall className="text-red-400">IDS status unavailable: {error}</TypographySmall>}
      {events && events.length === 0 && (
        <TypographySmall>No IDS events recorded. Events appear when the hub blocks or detects something.</TypographySmall>
      )}
      <div className="space-y-2">
        {(events || []).map((ev) => (
          <div
            key={ev.id}
            className="flex items-center justify-between rounded-sm border border-dark-300 bg-dark-100/50 backdrop-blur-sm p-2"
          >
            <div>
              <div className="flex items-center space-x-2">
                <TypographyMono>{ev.source}</TypographyMono>
                <Badge variant={sev(ev.severity)}>{ev.severity.toUpperCase()}</Badge>
              </div>
              <TypographySmall>{ev.message}</TypographySmall>
            </div>
            <TypographySmall className="block text-right">{new Date(ev.ts).toLocaleString()}</TypographySmall>
          </div>
        ))}
      </div>
      <TypographySmall className="mt-2 block text-dark-600">Source: /api/security/ids/status (local IDS ring)</TypographySmall>
    </TechPanel>
  )
}
