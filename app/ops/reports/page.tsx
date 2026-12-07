"use client"

import { useCallback, useEffect, useState } from "react"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { Window } from "@/components/ui/window"
import { FileBarChartIcon, KeyRound, RefreshCw } from "lucide-react"
import { TechPanel } from "@/components/ui/tech-panel"
import { TypographyHeading2, TypographyMono } from "@/components/ui/typography"
import { TechButton } from "@/components/ui/tech-button"
import { GridItem, GridLayout } from "@/components/ui/grid-layout"
import { Badge } from "@/components/ui/badge"

/**
 * Reports — real list from /api/live/reports (local-data/reports + engagement artifacts + IDS
 * count). GENERATE writes a new markdown report from the live system snapshot; VIEW reads a
 * generated report body (hub token required for content). No sample reports are rendered.
 */

interface ReportRow {
  id: string
  title: string
  size?: number
  modified: string
  type: "generated-report" | "engagement-artifact" | string
}

interface ReportList {
  ok: boolean
  reports?: ReportRow[]
  hostname?: string
  idsEventCount?: number
  generatedAt?: string
  error?: string
}

function fmtSize(n?: number) {
  if (n == null) return "—"
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`
}

export default function ReportsPage() {
  const [data, setData] = useState<ReportList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<{ title: string; content: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const headers = useCallback(
    (json = false) => {
      const h: Record<string, string> = {}
      if (json) h["Content-Type"] = "application/json"
      if (token.trim()) h.Authorization = `Bearer ${token.trim()}`
      return h
    },
    [token],
  )

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch("/api/live/reports", { cache: "no-store" })
      const d = (await r.json().catch(() => null)) as ReportList | null
      if (!r.ok || !d?.ok) {
        setError(d?.error || `Reports unavailable (HTTP ${r.status})`)
        setData(null)
        return
      }
      setError(null)
      setData(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reports unavailable")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const generate = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await fetch("/api/live/reports", { method: "POST", headers: headers(true), body: JSON.stringify({ op: "generate" }) })
      const d = (await r.json().catch(() => null)) as { ok?: boolean; name?: string; error?: string; detail?: string } | null
      if (!r.ok || !d?.ok) {
        setNotice(r.status === 401 || r.status === 403 ? "Generating needs the hub token (HUB_API_TOKEN)." : d?.error || d?.detail || `Failed (HTTP ${r.status})`)
        return
      }
      setNotice(`Generated ${d.name}`)
      await load()
    } finally {
      setBusy(false)
    }
  }

  const view = async (row: ReportRow) => {
    setNotice(null)
    const r = await fetch(`/api/live/reports?${new URLSearchParams({ name: row.title })}`, { cache: "no-store", headers: headers() })
    const d = (await r.json().catch(() => null)) as { ok?: boolean; content?: string; error?: string } | null
    if (!r.ok || !d?.ok) {
      setNotice(r.status === 401 || r.status === 403 ? "Viewing report content needs the hub token (HUB_API_TOKEN)." : d?.error || `Failed (HTTP ${r.status})`)
      return
    }
    setViewing({ title: row.title, content: d.content || "" })
  }

  const reports = data?.reports || []

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800 dot-bg">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="REPORTS & ANALYTICS" />
        <main className="hub-shell-scroll p-6">
          <Window title="SECURITY REPORTS" icon={<FileBarChartIcon size={16} />} variant="glass" size="full" className="mb-6">
            <GridLayout className="gap-6">
              <GridItem colSpan={2}>
                <TechPanel cornerAccent borderAccent>
                  <div className="flex items-center justify-between mb-4">
                    <TypographyHeading2>Available Reports</TypographyHeading2>
                    <TechButton size="sm" cornerAccent onClick={() => void load()} disabled={loading}>
                      <RefreshCw size={12} className={`mr-1 ${loading ? "animate-spin" : ""}`} /> REFRESH
                    </TechButton>
                  </div>
                  {error && <div className="text-sm text-red-400 font-mono mb-3">{error}</div>}
                  <div className="space-y-3">
                    {!loading && !error && reports.length === 0 && (
                      <div className="text-sm text-dark-600 font-mono">
                        No reports on disk yet (local-data/reports, engagement artifacts). Use GENERATE NEW REPORT to write one from the live system snapshot.
                      </div>
                    )}
                    {reports.map((report) => (
                      <div key={report.id} className="border border-dark-200 p-3 rounded-sm hover:border-dark-400 transition-colors">
                        <div className="flex justify-between items-center gap-3">
                          <div className="min-w-0">
                            <TypographyMono className="font-bold truncate">{report.title}</TypographyMono>
                            <div className="text-xs text-dark-600">
                              Modified: {new Date(report.modified).toLocaleString()} · {fmtSize(report.size)}
                            </div>
                          </div>
                          <div className="flex items-center space-x-3">
                            <Badge variant={report.type === "generated-report" ? "success" : "outline"}>
                              {report.type === "generated-report" ? "GENERATED" : "ENGAGEMENT"}
                            </Badge>
                            {report.type === "generated-report" && (
                              <TechButton size="sm" cornerAccent onClick={() => void view(report)}>
                                VIEW
                              </TechButton>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </TechPanel>
                {viewing && (
                  <TechPanel cornerAccent borderAccent className="mt-6" title={viewing.title}>
                    <pre className="text-xs font-mono whitespace-pre-wrap max-h-96 overflow-auto">{viewing.content}</pre>
                  </TechPanel>
                )}
              </GridItem>
              <GridItem colSpan={1}>
                <TechPanel cornerAccent borderAccent>
                  <TypographyHeading2 className="mb-4">Report Actions</TypographyHeading2>
                  <div className="space-y-3">
                    <label className="flex items-center gap-2 text-xs" title="HUB_API_TOKEN — needed to generate and view; memory only">
                      <KeyRound size={12} />
                      <input
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="Hub token"
                        aria-label="Hub token"
                        className="flex-1 h-8 bg-black/40 border border-dark-300 rounded-sm px-2 font-mono"
                      />
                    </label>
                    <TechButton className="w-full" cornerAccent onClick={() => void generate()} disabled={busy}>
                      {busy ? "GENERATING…" : "GENERATE NEW REPORT"}
                    </TechButton>
                    {notice && <div className="text-xs font-mono text-dark-700">{notice}</div>}
                  </div>
                </TechPanel>

                <TechPanel cornerAccent borderAccent className="mt-6">
                  <TypographyHeading2 className="mb-4">Sources</TypographyHeading2>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between items-center">
                      <span>Host</span>
                      <span className="font-mono text-xs">{data?.hostname || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Reports listed</span>
                      <span className="font-mono text-xs">{reports.length}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>IDS events (ring)</span>
                      <span className="font-mono text-xs">{data?.idsEventCount ?? "—"}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Listed at</span>
                      <span className="font-mono text-xs">{data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString() : "—"}</span>
                    </div>
                  </div>
                </TechPanel>
              </GridItem>
            </GridLayout>
          </Window>
        </main>
      </div>
    </div>
  )
}
