"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechCard, TechCardHeader, TechCardTitle, TechCardContent } from "@/components/ui/tech-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Bug, RefreshCw, ArrowRight, Download, ShieldCheck, ShieldAlert } from "lucide-react"

type Sub = {
  id: string
  title: string
  summary: string
  severity?: string
  status: "draft" | "review" | "submitted"
  updatedAt: string
  summaryHash?: string
  engagementId?: string
  program?: string
  platform?: string
  targets?: string[]
  scopeVerified?: boolean
}

type Eng = { id: string; name: string; client?: string; status: string; scope: string[]; findings: number }

export default function BountyPage() {
  const [subs, setSubs] = useState<Sub[]>([])
  const [title, setTitle] = useState("")
  const [summary, setSummary] = useState("")
  const [severity, setSeverity] = useState("medium")
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // osec5: engagement scope + report export
  const [engagements, setEngagements] = useState<Eng[]>([])
  const [platforms, setPlatforms] = useState<string[]>([])
  const [engagementId, setEngagementId] = useState("")
  const [program, setProgram] = useState("")
  const [platform, setPlatform] = useState("")
  const [targetsText, setTargetsText] = useState("")
  const [token, setToken] = useState("")
  const [exportErr, setExportErr] = useState<string | null>(null)
  const selectedEng = engagements.find((e) => e.id === engagementId) || null

  const refresh = useCallback(async () => {
    const data = await fetch("/api/bounty").then((r) => r.json())
    if (data?.ok) {
      setSubs(data.submissions || [])
      setEngagements(data.engagements || [])
      setPlatforms(data.platforms || [])
    }
  }, [])

  const exportReport = async (s: Sub, format: "md" | "json") => {
    setExportErr(null)
    try {
      const res = await fetch(`/api/bounty/export?id=${encodeURIComponent(s.id)}&format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) {
        setExportErr(res.status === 401 || res.status === 403 ? "Export needs the operator token (HUB_API_TOKEN)." : `Export failed (${res.status}).`)
        return
      }
      const blob = await res.blob()
      const name = (res.headers.get("content-disposition") || "").match(/filename="([^"]+)"/)?.[1] || `bounty-${s.id.slice(0, 8)}.${format}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = name
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setExportErr("network error")
    }
  }

  useEffect(() => {
    void refresh()
  }, [refresh])

  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await fetch("/api/bounty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          summary,
          severity,
          fromHub: "local",
          engagementId: engagementId || undefined,
          program: program || undefined,
          platform: platform || undefined,
          targets: targetsText.split(/[\n,]+/).map((t) => t.trim()).filter(Boolean),
        }),
      })
      const data = await res.json()
      if (!data?.ok) setErr(data?.error || "failed")
      else {
        setTitle("")
        setSummary("")
        setTargetsText("")
        await refresh()
      }
    } catch {
      setErr("network error")
    } finally {
      setBusy(false)
    }
  }

  const advance = async (id: string, status: string) => {
    await fetch("/api/bounty", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "status", id, status }),
    })
    await refresh()
  }

  return (
    <div className="hub-shell flex bg-black">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="BOUNTY / DISCLOSURE" subtitle="Legal business channel · engagement-scoped bug bounty + report export" />
        <div className="flex-1 space-y-6 overflow-auto p-4 md:p-6">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-7 border-gray-600 bg-transparent font-mono text-[10px]" onClick={() => void refresh()}>
              <RefreshCw className="mr-1 h-3 w-3" /> Refresh
            </Button>
            <Link href="/dev/modules">
              <Button size="sm" variant="outline" className="h-7 border-gray-600 bg-transparent font-mono text-[10px]">Module Bay</Button>
            </Link>
            <Link href="/docs/BOUNTY_DISCLOSURE.md">
              <Button size="sm" variant="outline" className="h-7 border-amber-800 bg-transparent font-mono text-[10px] text-amber-300">Policy doc</Button>
            </Link>
            <Badge variant="outline" className="border-amber-500/40 text-amber-300">lattice_sync: false</Badge>
          </div>

          <TechPanel title="SUBMIT WORTHY INTEL" subtitle="DRAFT → REVIEW → SUBMITTED · NO EXPLOIT BINARIES" cornerAccent borderAccent>
            <div className="space-y-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                className="w-full rounded border border-gray-700 bg-black px-2 py-1.5 font-mono text-[12px] text-white"
              />
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="rounded border border-gray-700 bg-black px-2 py-1 font-mono text-[11px] text-gray-300"
              >
                {["info", "low", "medium", "high", "critical"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <div className="grid gap-2 md:grid-cols-3">
                <select
                  value={engagementId}
                  onChange={(e) => setEngagementId(e.target.value)}
                  className="rounded border border-gray-700 bg-black px-2 py-1 font-mono text-[11px] text-gray-300"
                  data-testid="bounty-engagement"
                >
                  <option value="">No engagement (scope unverified)</option>
                  {engagements
                    .filter((e) => e.status !== "closed")
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                        {e.client ? ` · ${e.client}` : ""} ({e.status})
                      </option>
                    ))}
                </select>
                <input
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  placeholder="Program (e.g. Acme VDP)"
                  className="rounded border border-gray-700 bg-black px-2 py-1 font-mono text-[11px] text-white"
                />
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  className="rounded border border-gray-700 bg-black px-2 py-1 font-mono text-[11px] text-gray-300"
                >
                  <option value="">Platform…</option>
                  {platforms.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              {engagements.length === 0 && (
                <div className="font-mono text-[10px] text-gray-500" data-testid="bounty-no-engagements">
                  No engagements yet. Create one at{" "}
                  <Link href="/offsec/engagements" className="text-amber-300 underline">/offsec/engagements</Link> so its scope can verify your assets.
                </div>
              )}
              {selectedEng && (
                <div className="font-mono text-[10px] text-gray-400">
                  Scope: {selectedEng.scope.length ? selectedEng.scope.join(", ") : "— (empty scope: every asset will be refused)"} ·{" "}
                  {selectedEng.findings} findings
                </div>
              )}
              <textarea
                value={targetsText}
                onChange={(e) => setTargetsText(e.target.value)}
                placeholder="Assets / targets, one per line (checked against the engagement scope)"
                className="h-16 w-full rounded border border-gray-700 bg-black p-2 font-mono text-[11px] text-gray-200"
              />
              <textarea
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Defensive summary / disclosure narrative (no weaponized payloads)…"
                className="h-32 w-full rounded border border-gray-700 bg-black p-2 font-mono text-[12px] text-gray-200"
              />
              {err && <div className="font-mono text-[11px] text-red-400">{err}</div>}
              <Button size="sm" disabled={busy || !title.trim() || !summary.trim()} onClick={() => void submit()} className="font-mono text-[11px]">
                <Bug className="mr-1 h-3.5 w-3.5" /> Create draft
              </Button>
            </div>
          </TechPanel>

          <TechPanel title="PIPELINE" subtitle="CROWDSOURCE / BOUNTY / LICENSED DISCLOSURE" cornerAccent borderAccent>
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Operator token for export (if required)"
                  className="rounded border border-gray-700 bg-black px-2 py-1 font-mono text-[10px] text-gray-300"
                />
                {exportErr && <span className="font-mono text-[10px] text-red-400">{exportErr}</span>}
              </div>
              {subs.length === 0 && <div className="font-mono text-[11px] text-gray-500">No submissions yet.</div>}
              {subs.map((s) => (
                <TechCard key={s.id} variant="default" cornerAccent>
                  <TechCardHeader>
                    <TechCardTitle className="flex items-center gap-2 text-xs">
                      {s.title}
                      <Badge variant="outline" className="border-gray-600 font-mono text-[9px]">{s.status}</Badge>
                      {s.severity && <Badge variant="outline" className="border-amber-700/50 font-mono text-[9px] text-amber-300">{s.severity}</Badge>}
                      {s.platform && <Badge variant="outline" className="border-gray-700 font-mono text-[9px]">{s.platform}</Badge>}
                      {s.scopeVerified ? (
                        <Badge variant="outline" className="border-emerald-700/60 font-mono text-[9px] text-emerald-300">
                          <ShieldCheck className="mr-1 h-3 w-3" /> scope verified
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-gray-700 font-mono text-[9px] text-gray-400">
                          <ShieldAlert className="mr-1 h-3 w-3" /> scope unverified
                        </Badge>
                      )}
                    </TechCardTitle>
                  </TechCardHeader>
                  <TechCardContent>
                    <p className="mb-2 whitespace-pre-wrap text-[11px] text-gray-400">{s.summary.slice(0, 400)}</p>
                    {(s.program || s.targets?.length) && (
                      <div className="mb-2 font-mono text-[10px] text-gray-500">
                        {s.program && <span>program: {s.program} </span>}
                        {s.targets?.length ? <span>· assets: {s.targets.join(", ")}</span> : null}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {s.status === "draft" && (
                        <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={() => void advance(s.id, "review")}>
                          → review <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      )}
                      {s.status === "review" && (
                        <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={() => void advance(s.id, "submitted")}>
                          → submitted <ArrowRight className="ml-1 h-3 w-3" />
                        </Button>
                      )}
                      <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={() => void exportReport(s, "md")}>
                        <Download className="mr-1 h-3 w-3" /> .md
                      </Button>
                      <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={() => void exportReport(s, "json")}>
                        <Download className="mr-1 h-3 w-3" /> .json
                      </Button>
                      <span className="font-mono text-[9px] text-gray-600">{s.updatedAt}</span>
                    </div>
                  </TechCardContent>
                </TechCard>
              ))}
            </div>
          </TechPanel>
        </div>
      </div>
    </div>
  )
}
