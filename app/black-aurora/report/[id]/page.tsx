"use client"

/** Invite activity report (real data from the invite store; approver token required). */
import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import { ClassificationHeader } from "@/components/aurora/classification-header"
import { StatusBadge } from "@/components/aurora/status-badge"
import { RedactedText } from "@/components/aurora/redacted-text"
import { GlitchText } from "@/components/aurora/glitch-text"
import { ScanlineOverlay } from "@/components/aurora/scanline-overlay"
import { TimestampFooter } from "@/components/aurora/timestamp-footer"
import { Countdown } from "@/components/aurora/countdown"

type Report = {
  id: string
  purpose: string
  role: string | null
  label: string
  status: string
  uses: number
  maxUses: number
  downloads: number
  expiresAt: string | null
  redeemedBy: string | null
  redeemedAt: string | null
  hashed: boolean
  audit: Array<{ at: string; action: string; detail?: string }>
}

export default function InviteReportPage() {
  const params = useParams()
  const id = String(params.id || "")
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState("")
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    let token = ""
    try {
      token = sessionStorage.getItem("hub-approver-token") || ""
    } catch {
      token = ""
    }
    if (!token) {
      setError("APPROVER TOKEN REQUIRED — open the admin panel first")
      return
    }
    fetch(`/api/black-aurora/report/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
      .then((r) => r.json())
      .then((d) => (d.ok ? setReport(d.report) : setError(String(d.error || "not available").toUpperCase())))
      .catch((e) => setError(String(e)))
  }, [id])

  if (closed) {
    return (
      <main className="min-h-screen bg-black flex flex-col items-center justify-center">
        <GlitchText text="[VIEW CLOSED]" className="text-white/60 tracking-widest" intensity="high" />
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-black flex flex-col ba-no-print">
      <ScanlineOverlay intensity="light" />
      <ClassificationHeader level="CONFIDENTIAL" />
      <div className="sticky top-0 z-40 bg-black border-b border-white/20 p-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <span className="text-white/50 text-xs font-mono">REPORT // INVITE {id}</span>
          <Countdown seconds={300} onComplete={() => setClosed(true)} />
        </div>
      </div>
      <div className="flex-1 p-6 max-w-4xl mx-auto w-full space-y-6 font-mono">
        {error ? <p className="text-xs text-white/70 tracking-widest">{error}</p> : null}
        {report ? (
          <>
            <header className="border border-white/20 p-6 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div><p className="text-white/40">LABEL</p><p className="text-white">{report.label}</p></div>
              <div><p className="text-white/40">PURPOSE</p><p className="text-white">{report.purpose}{report.role ? `/${report.role}` : ""}</p></div>
              <div><p className="text-white/40">STATUS</p><StatusBadge status={report.status === "active" ? "ACTIVE" : report.status === "revoked" ? "DESTROYED" : report.status === "expired" ? "EXPIRED" : "PENDING"} /></div>
              <div><p className="text-white/40">CODE</p><p className="text-white">{report.hashed ? <RedactedText text="HASHED-AT-REST" /> : "legacy plaintext"}</p></div>
              <div><p className="text-white/40">USES</p><p className="text-white">{report.uses}/{report.maxUses}</p></div>
              <div><p className="text-white/40">DOWNLOADS</p><p className="text-white">{report.downloads}</p></div>
              <div><p className="text-white/40">EXPIRES</p><p className="text-white">{report.expiresAt || "—"}</p></div>
              <div><p className="text-white/40">REDEEMED</p><p className="text-white">{report.redeemedAt ? `${report.redeemedAt} (${report.redeemedBy})` : "—"}</p></div>
            </header>
            <section className="border border-white/20 p-6 space-y-2">
              <h2 className="text-xs tracking-widest text-white/60">AUDIT TRAIL ({report.audit.length})</h2>
              <ul className="text-xs text-white/60 space-y-1">
                {report.audit.slice().reverse().map((a, i) => (
                  <li key={i}>{a.at} · {a.action}{a.detail ? ` · ${a.detail}` : ""}</li>
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </div>
      <TimestampFooter />
    </main>
  )
}
