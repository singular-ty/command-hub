"use client"

import { useCallback, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Brain, Database, Activity, Target, Network } from "lucide-react"

/**
 * Learning System Dashboard — real data only.
 *
 * Numbers come from the in-process brain-hemisphere learning loop (GET /api/brain/runtime,
 * HUB_API_TOKEN required; the token is held in memory only). Incident patterns have no real
 * source yet: the old self-healing incident store was removed, so that tab shows an honest
 * "not connected" state instead of invented rows. Nothing here is random or hardcoded.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

type BrainMetrics = {
  asks: number
  symbolicHits: number
  fallbacks: number
  modelAnswers: number
  modelUnavailable: number
  modelErrors: number
  writeBacks: number
  confirmed: number
  forgotten: number
  hitRate: number | null
  avgHitLatencyMs: number | null
  avgFallbackLatencyMs: number | null
  since: string
}

type BrainSnapshot = {
  ok: boolean
  modelMode?: string
  embedder?: { id: string | null; reason: string | null }
  pool?: { size: number; learned: number; maxLearned: number; keys: string[] }
  metrics?: BrainMetrics
  error?: string
}

const fmt = (v: number | null | undefined, digits = 0, suffix = "") =>
  v == null || Number.isNaN(v) ? "—" : `${v.toFixed(digits)}${suffix}`

export function LearningDashboard() {
  const [token, setToken] = useState("")
  const [snap, setSnap] = useState<BrainSnapshot | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    setErr(null)
    try {
      const h: Record<string, string> = { "Cache-Control": "no-store" }
      if (token) h.Authorization = `Bearer ${token}`
      const r = await fetch("/api/brain/runtime", { cache: "no-store", headers: h })
      const j = (await r.json().catch(() => ({}))) as BrainSnapshot
      if (!r.ok || !j.ok) {
        setSnap(null)
        setErr(r.status === 401 || r.status === 403 ? "Hub token required (HUB_API_TOKEN)." : j.error || `HTTP ${r.status}`)
        return
      }
      setSnap(j)
      setLoadedAt(new Date())
    } catch (e) {
      setSnap(null)
      setErr(`Brain runtime unreachable: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }, [token])

  const m = snap?.metrics
  const pool = snap?.pool

  return (
    <div className="space-y-6">
      <Card className="bg-dark-50 border-dark-300">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-cyan-400" />
            Learning System Dashboard
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="HUB_API_TOKEN (memory only)"
              className="max-w-xs"
            />
            <Button onClick={() => void load()} disabled={busy} variant="outline" size="sm">
              {busy ? "Loading…" : snap ? "Refresh" : "Load from /api/brain/runtime"}
            </Button>
            <span className="text-xs text-gray-400">
              {err
                ? err
                : loadedAt
                  ? `Measured by the brain-hemisphere runtime, loaded ${loadedAt.toLocaleTimeString()}`
                  : "Not loaded — no values are shown until the real runtime answers."}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Stat label="Asks handled" value={m ? String(m.asks) : "—"} />
            <Stat label="Learned entries" value={pool ? `${pool.learned} / ${pool.maxLearned}` : "—"} />
            <Stat label="Symbolic hit rate" value={m ? fmt(m.hitRate == null ? null : m.hitRate * 100, 1, "%") : "—"} />
            <Stat label="Write-backs" value={m ? String(m.writeBacks) : "—"} />
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="metrics" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="metrics">Learning Metrics</TabsTrigger>
          <TabsTrigger value="knowledge">Knowledge Pool</TabsTrigger>
          <TabsTrigger value="patterns">Incident Patterns</TabsTrigger>
          <TabsTrigger value="training">Training Data</TabsTrigger>
        </TabsList>

        <TabsContent value="metrics" className="space-y-4">
          {!m ? (
            <Empty icon={<Activity className="h-10 w-10 mx-auto mb-3 text-gray-500" />} title="No metrics loaded">
              Load the brain runtime above. Counters start when the hub process starts and only count real asks.
            </Empty>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Stat label="Model answers" value={String(m.modelAnswers)} />
              <Stat label="Model unavailable" value={String(m.modelUnavailable)} />
              <Stat label="Model errors" value={String(m.modelErrors)} />
              <Stat label="Fallbacks to model" value={String(m.fallbacks)} />
              <Stat label="Confirmed by operator" value={String(m.confirmed)} />
              <Stat label="Forgotten" value={String(m.forgotten)} />
              <Stat label="Avg symbolic hit latency" value={fmt(m.avgHitLatencyMs, 1, " ms")} />
              <Stat label="Avg model fallback latency" value={fmt(m.avgFallbackLatencyMs, 1, " ms")} />
              <Stat label="Counting since" value={new Date(m.since).toLocaleString()} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="knowledge" className="space-y-4">
          <Card className="bg-dark-50 border-dark-300">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-5 w-5" />
                Knowledge Pool
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!pool ? (
                <Empty icon={<Database className="h-10 w-10 mx-auto mb-3 text-gray-500" />} title="Not loaded">
                  The pool lives in the brain-hemisphere runtime. Load it above to see real entries.
                </Empty>
              ) : (
                <div className="space-y-2 text-sm">
                  <div>
                    Pool size <span className="font-mono">{pool.size}</span> · learned{" "}
                    <span className="font-mono">{pool.learned}</span> · model mode{" "}
                    <span className="font-mono">{snap?.modelMode ?? "—"}</span> · embedder{" "}
                    <span className="font-mono">{snap?.embedder?.id ?? "none"}</span>
                  </div>
                  {pool.keys.length === 0 ? (
                    <div className="text-gray-400">No entries yet.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {pool.keys.slice(0, 60).map((k) => (
                        <Badge key={k} variant="outline" className="text-xs font-mono">
                          {k}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="patterns" className="space-y-4">
          <Card className="bg-dark-50 border-dark-300">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Network className="h-5 w-5" />
                Incident Patterns
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Empty icon={<Target className="h-10 w-10 mx-auto mb-3 text-gray-500" />} title="Not connected">
                No incident source is wired to this dashboard. The old self-healing incident store produced invented
                incidents and was removed. Patterns will appear here only when a real incident feed (for example
                Heimdall health events or the audit timeline) is connected.
              </Empty>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="training" className="space-y-4">
          <Card className="bg-dark-50 border-dark-300">
            <CardContent className="p-4 text-sm text-gray-300 space-y-2">
              <div>
                This dashboard has no training pipeline of its own. Real training in the hub runs through{" "}
                <a className="underline" href="/ai/symtrain">Σ3D-SYMTRAIN</a> (verified trained packs) on samples captured in{" "}
                <a className="underline" href="/signal/glyphsnap">GlyphSnap</a>, and the brain runtime learns from confirmed asks
                (see Write-backs above).
              </div>
              <div className="text-gray-400">Incident-pattern training: NOT BUILT — needs a real incident feed first.</div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-dark-100 border border-dark-300 rounded p-4 text-center">
      <div className="text-2xl font-bold text-cyan-400 font-mono">{value}</div>
      <div className="text-sm text-gray-400">{label}</div>
    </div>
  )
}

function Empty({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="text-center py-8 text-gray-400">
      {icon}
      <h3 className="text-lg font-semibold mb-2">{title}</h3>
      <p className="text-sm max-w-xl mx-auto">{children}</p>
    </div>
  )
}
