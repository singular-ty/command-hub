"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"

interface IronMirrorLog {
  id: string
  report_id: string
  classification: string
  threat_vector: string
  core_status: string
  /** no measured source — null renders "not measured" */
  resonance_integrity: number | null
  logged_at: string
  suspect?: string
}

type IdsEventJson = { id: string; ts: string; severity: string; source: string; message: string; kind?: string }

/** Map recorded IDS events (GET /api/security/ids/status) to breach-log rows. Exported for tests. */
export function logsFromIds(events: IdsEventJson[]): IronMirrorLog[] {
  return events
    .filter((e) => ["medium", "high", "critical"].includes(e.severity))
    .map((e) => ({
      id: e.id,
      report_id: `IDS-${e.id.slice(0, 12)}`,
      classification: e.severity.toUpperCase(),
      threat_vector: e.message,
      core_status: /blocked/i.test(e.message) || e.kind === "blocked" ? "BLOCKED" : "LOGGED",
      resonance_integrity: null,
      logged_at: e.ts,
      suspect: e.source,
    }))
}

export function IronMirrorLogs() {
  // Real recorded IDS detections (medium+) from the hub's IDS ring.
  const [logs, setLogs] = useState<IronMirrorLog[]>([])
  const [feed, setFeed] = useState<string | null>("loading /api/security/ids/status")
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch("/api/security/ids/status", { cache: "no-store" })
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status >= 400 || !body.ok) {
          setFeed(`IDS unavailable: ${body.error || `HTTP ${r.status}`}`)
          return
        }
        const rows = logsFromIds(Array.isArray(body.events) ? body.events : [])
        setLogs(rows)
        setFeed(rows.length ? null : "No medium/high/critical IDS detections recorded.")
      } catch (e) {
        if (!cancelled) setFeed(e instanceof Error ? e.message : "network error")
      }
    }
    void load()
    const t = setInterval(load, 15000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [])

  return (
    <Card className="bg-gray-900/50 border-gray-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-mono text-gray-400 flex items-center justify-between">
          <span>IRONMIRROR BREACH LOGS</span>
          <Badge variant="outline" className="border-red-800 text-red-400">
            SOURCE: IDS RING
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[400px]">
          <div className="space-y-3">
            {feed && <p className="text-xs text-gray-500 font-mono">{feed}</p>}
            {logs.map((log) => (
              <div key={log.id} className="p-4 bg-gray-800/50 rounded border border-gray-700">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-red-900 text-red-300">{log.report_id}</Badge>
                    <Badge variant="outline" className="border-purple-800 text-purple-400">
                      {log.classification}
                    </Badge>
                  </div>
                  <div className="text-xs text-gray-500 font-mono">{new Date(log.logged_at).toLocaleString()}</div>
                </div>

                <div className="space-y-2 text-sm">
                  <div>
                    <span className="text-gray-500">Threat Vector:</span>
                    <span className="ml-2 text-gray-300">{log.threat_vector}</span>
                  </div>
                  {log.suspect && (
                    <div>
                      <span className="text-gray-500">Suspect:</span>
                      <span className="ml-2 text-amber-400 font-mono">{log.suspect}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-4">
                    <div>
                      <span className="text-gray-500">Core Status:</span>
                      <Badge className={`ml-2 ${log.core_status === "BLOCKED" ? "bg-emerald-600" : "bg-amber-600"}`}>{log.core_status}</Badge>
                    </div>
                    <div>
                      <span className="text-gray-500">Resonance:</span>
                      <span className="ml-2 text-cyan-400 font-mono">
                        {log.resonance_integrity === null ? "not measured" : `${(log.resonance_integrity * 100).toFixed(1)}%`}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
