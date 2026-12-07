"use client"

import { useState, useEffect } from "react"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { Filter, Activity, Eye, EyeOff } from "lucide-react"

interface SignalLog {
  id: string
  timestamp: string
  frequency: string
  protocol: string
  strength: number
  content: string
  repeating: boolean
}

export default function SigintPage() {
  const [protocolFilter, setProtocolFilter] = useState("ALL")
  const [signalDriftMode, setSignalDriftMode] = useState(false)
  // Real RTL-SDR peaks only (GET /api/sigint/spectrum → rtl_power). Empty until a receiver reports.
  const [signalLogs, setSignalLogs] = useState<SignalLog[]>([])
  const [spectrumData, setSpectrumData] = useState<Array<number | null>>(new Array(50).fill(null))
  const [feed, setFeed] = useState<{
    receiver: "rtl-sdr" | "none" | "loading" | "error"
    detail: string
    needed: string | null
    range: { startHz: number; endHz: number } | null
    floorDb: number | null
    generatedAt: string | null
  }>({ receiver: "loading", detail: "querying /api/sigint/spectrum", needed: null, range: null, floorDb: null, generatedAt: null })

  // Poll the real feed every 10 s (one rtl_power sweep per poll when a receiver is attached)
  useEffect(() => {
    let cancelled = false
    let prevPeaks: number[] = []
    const poll = async () => {
      try {
        const r = await fetch("/api/sigint/spectrum?start=88M&end=108M&bin=50k&buckets=50", { cache: "no-store" })
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status >= 400) {
          setFeed((f) => ({ ...f, receiver: "error", detail: body?.error ? `${body.error} (HTTP ${r.status})` : `HTTP ${r.status}` }))
          return
        }
        setFeed({
          receiver: body.receiver === "rtl-sdr" ? "rtl-sdr" : "none",
          detail: String(body.detail || ""),
          needed: body.needed || null,
          range: body.range ? { startHz: body.range.startHz, endHz: body.range.endHz } : null,
          floorDb: typeof body.floorDb === "number" ? body.floorDb : null,
          generatedAt: body.generatedAt || null,
        })
        const display: Array<{ hz: number; db: number } | null> = Array.isArray(body.display) ? body.display : []
        const dbs = display.filter(Boolean).map((b) => (b as { db: number }).db)
        const lo = dbs.length ? Math.min(...dbs) : 0
        const hi = dbs.length ? Math.max(...dbs) : 0
        setSpectrumData(display.map((b) => (b && hi > lo ? ((b.db - lo) / (hi - lo)) * 100 : null)))
        const peaks: Array<{ hz: number; db: number; overFloorDb: number }> = Array.isArray(body.peaks) ? body.peaks : []
        const ts = new Date(body.generatedAt || Date.now()).toLocaleTimeString()
        const binHz = Number(body.range?.binHz) || 50e3
        const logs = peaks.map((p) => ({
          id: `${body.generatedAt}-${p.hz}`,
          timestamp: ts,
          frequency: `${(p.hz / 1e6).toFixed(3)} MHz`,
          protocol: "UNCLASSIFIED",
          strength: p.overFloorDb,
          content: `Power peak ${p.db.toFixed(1)} dB (${p.overFloorDb} dB over floor) — rtl_power, not demodulated`,
          repeating: prevPeaks.some((h) => Math.abs(h - p.hz) <= binHz),
        }))
        prevPeaks = peaks.map((p) => p.hz)
        if (logs.length) setSignalLogs((prev) => [...logs, ...prev].slice(0, 50))
      } catch (e) {
        if (!cancelled) setFeed((f) => ({ ...f, receiver: "error", detail: e instanceof Error ? e.message : "network error" }))
      }
    }
    void poll()
    const interval = setInterval(poll, 10000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  const filteredLogs = signalLogs.filter((log) => protocolFilter === "ALL" || log.protocol === protocolFilter)

  const getSignalStyle = (log: SignalLog) => {
    if (!signalDriftMode) return {}

    if (log.strength < 15) {
      return { filter: "blur(1px)", opacity: 0.6 }
    }

    if (log.repeating) {
      return {
        outline: "2px solid #10b981",
        outlineOffset: "2px",
        backgroundColor: "rgba(16, 185, 129, 0.1)",
      }
    }

    return {}
  }

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="SIGINT - SIGNAL INTELLIGENCE" />
        <main className="flex-1 overflow-auto p-6 space-y-6">
          {/* Controls */}
          <TechPanel cornerAccent borderAccent>
            <div className="flex flex-wrap gap-4 items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Filter size={16} />
                  <select
                    value={protocolFilter}
                    onChange={(e) => setProtocolFilter(e.target.value)}
                    className="bg-dark-base border border-green-400/30 rounded px-3 py-1 text-green-400 focus:outline-none focus:border-green-400"
                  >
                    <option value="ALL">All Protocols</option>
                    <option value="AM">AM</option>
                    <option value="FM">FM</option>
                    <option value="Digital">Digital</option>
                    <option value="UNCLASSIFIED">Unclassified (power peaks)</option>
                  </select>
                </div>

                <TechButton
                  onClick={() => setSignalDriftMode(!signalDriftMode)}
                  variant={signalDriftMode ? "default" : "outline"}
                  className="flex items-center gap-2"
                >
                  {signalDriftMode ? <Eye size={16} /> : <EyeOff size={16} />}
                  Signal Drift Mode
                </TechButton>
              </div>

              <Badge variant="outline" className="text-green-400">
                {filteredLogs.length} Peaks Logged
              </Badge>
              <Badge variant="outline" className={feed.receiver === "rtl-sdr" ? "text-green-400" : "text-yellow-400"}>
                RECEIVER: {feed.receiver.toUpperCase()}
              </Badge>
            </div>
          </TechPanel>

          {/* Spectrum Analyzer */}
          <TechPanel title="SPECTRUM ANALYZER" cornerAccent borderAccent>
            {feed.receiver !== "rtl-sdr" && (
              <div className="p-3 mb-2 rounded border border-yellow-400/30 text-xs text-yellow-300 space-y-1">
                <p className="font-mono">
                  {feed.receiver === "loading" ? "Querying receiver…" : feed.receiver === "error" ? "Spectrum feed error" : "No receiver attached"}
                </p>
                <p className="text-gray-400">{feed.detail}</p>
                {feed.needed && <p className="text-gray-400">Needed: {feed.needed}</p>}
              </div>
            )}
            <div className="h-32 flex items-end justify-between gap-1 p-4 bg-black/30 rounded">
              {spectrumData.map((value, index) => (
                <div
                  key={index}
                  className="bg-gradient-to-t from-green-400 via-yellow-400 to-red-400 w-2 transition-all duration-200"
                  style={{ height: `${value ?? 0}%` }}
                />
              ))}
            </div>
            <div className="flex justify-between text-xs text-gray-400 mt-2">
              <span>{feed.range ? `${(feed.range.startHz / 1e6).toFixed(1)} MHz` : "—"}</span>
              <span>
                {feed.floorDb !== null ? `floor ${feed.floorDb} dB` : "relative power (min–max of sweep)"}
                {feed.generatedAt ? ` · ${new Date(feed.generatedAt).toLocaleTimeString()}` : ""}
              </span>
              <span>{feed.range ? `${(feed.range.endHz / 1e6).toFixed(1)} MHz` : "—"}</span>
            </div>
          </TechPanel>

          {/* Live Signal Logs */}
          <TechPanel title="LIVE SIGNAL LOGS" cornerAccent borderAccent>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {filteredLogs.length === 0 && (
                <p className="text-sm text-gray-400 font-mono">
                  No signals logged. Entries appear only when a real rtl_power sweep finds a peak ≥10 dB over the noise floor.
                </p>
              )}
              {filteredLogs.map((log) => (
                <div
                  key={log.id}
                  className="bg-dark-100/10 p-3 rounded border border-dark-300/20 transition-all duration-300"
                  style={getSignalStyle(log)}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                      <Badge variant="outline" className="text-xs">
                        {log.protocol}
                      </Badge>
                      <span className="font-mono text-sm text-green-400">{log.frequency}</span>
                      <span className="text-xs text-gray-400">{log.timestamp}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {log.repeating && (
                        <Badge variant="default" className="text-xs bg-green-600">
                          REPEAT
                        </Badge>
                      )}
                      <div className="flex items-center gap-1">
                        <Activity size={12} />
                        <span
                          className={`text-xs ${
                            log.strength > 30
                              ? "text-green-400"
                              : log.strength > 15
                                ? "text-yellow-400"
                                : "text-red-400"
                          }`}
                        >
                          +{log.strength} dB
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-gray-300">{log.content}</p>
                </div>
              ))}
            </div>
          </TechPanel>
        </main>
      </div>
    </div>
  )
}
