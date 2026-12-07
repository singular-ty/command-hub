"use client"

/**
 * AURORA BLACK invite generator + hub node (pod) panel.
 * Every call carries HUB_APPROVER_TOKEN (scope "approve"), held in this tab's sessionStorage only.
 * Codes are shown exactly once at creation; the hub stores only a keyed hash of each code.
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ScanlineOverlay } from "@/components/aurora/scanline-overlay"
import { ClassificationHeader } from "@/components/aurora/classification-header"
import { TimestampFooter } from "@/components/aurora/timestamp-footer"
import { StatusBadge } from "@/components/aurora/status-badge"
import { GlitchText } from "@/components/aurora/glitch-text"

type InviteRow = {
  code: string
  id: string
  purpose: "portal" | "operator"
  role: "owner" | "operator" | null
  hashed: boolean
  label: string
  expiresAt: string | null
  maxUses: number
  uses: number
  revoked: boolean
  downloads: number
  redeemedBy: string | null
  redeemedAt: string | null
  status: "active" | "exhausted" | "expired" | "revoked"
  hasGrant: boolean
  audit: Array<{ at: string; action: string; detail?: string }>
}

type PodRow = { handle: string; url: string; source: string; status: "up" | "down" | "unknown"; latencyMs: number | null; detail: string | null; checkedAt: string }

const KEY = "hub-approver-token"
const field = "w-full bg-black border border-white/30 px-3 py-2 font-mono text-sm text-white focus:border-white focus:outline-none rounded-none"
const btn = "border border-white px-4 py-2 font-mono text-xs tracking-widest text-white hover:bg-white hover:text-black disabled:opacity-40 rounded-none"
const link = "font-mono text-xs text-white/50 underline underline-offset-4"

function badge(s: InviteRow["status"]) {
  return s === "active" ? "ACTIVE" : s === "revoked" ? "DESTROYED" : s === "expired" ? "EXPIRED" : "PENDING"
}

export default function BlackAuroraAdminPage() {
  const [token, setToken] = useState("")
  const [invites, setInvites] = useState<InviteRow[]>([])
  const [pods, setPods] = useState<PodRow[]>([])
  const [self, setSelf] = useState("")
  const [mode, setMode] = useState("bundle")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<{ code: string; link: string; id: string; purpose: string } | null>(null)

  const [label, setLabel] = useState("")
  const [instructions, setInstructions] = useState("")
  const [expiresInHours, setExpiresInHours] = useState("168")
  const [maxUses, setMaxUses] = useState("1")
  const [purpose, setPurpose] = useState<"portal" | "operator">("portal")
  const [role, setRole] = useState<"operator" | "owner">("operator")
  const [podHandle, setPodHandle] = useState("")
  const [podUrl, setPodUrl] = useState("")

  useEffect(() => {
    try {
      setToken(sessionStorage.getItem(KEY) || "")
    } catch {
      /* memory only */
    }
  }, [])

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const refresh = useCallback(async () => {
    if (!token) return
    setError("")
    try {
      const [ri, rp] = await Promise.all([
        fetch("/api/black-aurora/invites", { headers: headers(), cache: "no-store" }),
        fetch("/api/aurora/pods", { headers: headers(), cache: "no-store" }),
      ])
      const di = await ri.json()
      const dp = await rp.json()
      if (!ri.ok || !di.ok) setError(String(di.error || di.detail || `HTTP ${ri.status}`))
      else {
        setInvites(di.invites || [])
        setMode(di.mode || "bundle")
      }
      if (rp.ok && dp.ok) {
        setPods(dp.pods || [])
        setSelf(dp.self || "")
      }
    } catch (e) {
      setError(String(e))
    }
  }, [headers, token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const saveToken = (t: string) => {
    setToken(t)
    try {
      if (t) sessionStorage.setItem(KEY, t)
      else sessionStorage.removeItem(KEY)
    } catch {
      /* memory only */
    }
  }

  const create = async () => {
    setBusy(true)
    setCreated(null)
    setError("")
    try {
      const res = await fetch("/api/black-aurora/invites", {
        method: "POST",
        headers: headers(),
        cache: "no-store",
        body: JSON.stringify({
          action: "create",
          purpose,
          role,
          label: label || "invite",
          instructions: instructions || undefined,
          expiresInHours: expiresInHours === "" ? null : Number(expiresInHours),
          maxUses: Number(maxUses) || 1,
        }),
      })
      const data = await res.json()
      if (!data.ok) setError(data.error || "create failed")
      else {
        setCreated({ code: data.code, link: `${window.location.origin}${data.link}`, id: data.id, purpose })
        setLabel("")
        setInstructions("")
        await refresh()
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (id: string) => {
    if (!confirm(`Revoke invite ${id}?`)) return
    setBusy(true)
    try {
      const res = await fetch("/api/black-aurora/invites", { method: "POST", headers: headers(), body: JSON.stringify({ action: "revoke", id }) })
      const data = await res.json()
      if (!data.ok) setError(data.error || "revoke failed")
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const addPod = async () => {
    setError("")
    const res = await fetch("/api/aurora/pods", { method: "POST", headers: headers(), body: JSON.stringify({ action: "add", handle: podHandle, url: podUrl }) })
    const data = await res.json()
    if (!data.ok) setError(data.error || "pod add failed")
    else {
      setPodHandle("")
      setPodUrl("")
      await refresh()
    }
  }

  const removePod = async (handle: string) => {
    await fetch("/api/aurora/pods", { method: "POST", headers: headers(), body: JSON.stringify({ action: "remove", handle }) })
    await refresh()
  }

  const copyCreated = () => {
    if (!created) return
    const text =
      created.purpose === "operator"
        ? [`AURORA BLACK — operator invite`, ``, `Open on the hub host: ${created.link}`, `Fallback code: ${created.code}`].join("\n")
        : [
            `BLACK AURORA LABS — tester invite`,
            ``,
            `Drop link: ${created.link}`,
            `Or enter code at ${window.location.origin}/black-aurora/verify : ${created.code}`,
            `Single-use, expires. Do not forward.`,
          ].join("\n")
    void navigator.clipboard.writeText(text)
  }

  return (
    <main className="min-h-screen bg-black flex flex-col ba-no-print">
      <ScanlineOverlay intensity="light" />
      <ClassificationHeader level="SECRET" />

      <div className="flex-1 p-6 md:p-10 max-w-5xl mx-auto w-full space-y-8">
        <div className="text-center space-y-2">
          <GlitchText text="AURORA BLACK" className="text-2xl tracking-[0.3em] text-white" intensity="low" />
          <p className="font-mono text-xs tracking-[0.2em] text-white/40">INVITE GENERATOR // APPROVER ONLY</p>
          <p className="font-mono text-xs text-white/30">
            MODE: {mode} · NODE: {self || "—"} · <Link href="/black-aurora" className="underline underline-offset-4">invitee landing</Link>
          </p>
        </div>

        <section className="border border-white/30 p-4 space-y-3">
          <p className="font-mono text-xs tracking-widest text-white/50">APPROVER AUTH</p>
          <input type="password" autoComplete="off" value={token} onChange={(e) => saveToken(e.target.value)} placeholder="HUB_APPROVER_TOKEN" className={field} />
          <button onClick={() => void refresh()} className={btn}>REFRESH</button>
          {error ? <p className="font-mono text-xs text-white/80">{error}</p> : null}
        </section>

        <section className="border border-white/30 p-4 space-y-3">
          <p className="font-mono text-xs tracking-widest text-white/50">MINT INVITE</p>
          <div className="flex flex-wrap gap-4 font-mono text-xs text-white/60">
            <label className="flex items-center gap-2">
              <input type="radio" checked={purpose === "portal"} onChange={() => setPurpose("portal")} /> TESTER PORTAL (download)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={purpose === "operator"} onChange={() => setPurpose("operator")} /> HUB OPERATOR (login + TOTP)
            </label>
            {purpose === "operator" ? (
              <select value={role} onChange={(e) => setRole(e.target.value as "operator" | "owner")} className="bg-black border border-white/30 px-2 py-1 text-white rounded-none">
                <option value="operator">operator</option>
                <option value="owner">owner</option>
              </select>
            ) : null}
          </div>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Recipient label (e.g. tester-1)" className={field} />
          <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Instructions (optional)" rows={4} className={field} />
          <div className="flex flex-wrap gap-3">
            <label className="font-mono text-xs text-white/40 flex items-center gap-2">
              EXPIRES (h, max 720)
              <input value={expiresInHours} onChange={(e) => setExpiresInHours(e.target.value)} className="w-20 bg-black border border-white/30 px-2 py-1 font-mono text-sm text-white rounded-none" />
            </label>
            <label className="font-mono text-xs text-white/40 flex items-center gap-2">
              MAX USES
              <input value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className="w-16 bg-black border border-white/30 px-2 py-1 font-mono text-sm text-white rounded-none" />
            </label>
          </div>
          <button onClick={() => void create()} disabled={busy || !token} className={btn}>GENERATE CODE + SIGNED LINK</button>
          {created ? (
            <div className="border border-white/40 p-3 space-y-2">
              <StatusBadge status="VERIFIED" />
              <p className="font-mono text-xs text-white/50">SHOWN ONCE — the hub keeps only a keyed hash.</p>
              <p className="font-mono text-lg tracking-[0.4em] text-white">{created.code}</p>
              <p className="font-mono text-xs text-white/60 break-all">{created.link}</p>
              <button onClick={copyCreated} className={link}>COPY INVITE MESSAGE</button>
            </div>
          ) : null}
        </section>

        <section className="border border-white/30 p-4 space-y-4">
          <p className="font-mono text-xs tracking-widest text-white/50">INVITES ({invites.length})</p>
          {invites.length === 0 ? (
            <p className="font-mono text-xs text-white/30">No invites.</p>
          ) : (
            <ul className="space-y-4">
              {invites.map((inv) => (
                <li key={inv.id} className="border border-white/20 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm tracking-widest text-white">
                      {inv.id} · {inv.purpose.toUpperCase()}
                      {inv.role ? `/${inv.role.toUpperCase()}` : ""}
                      {inv.hashed ? " · HASHED" : " · LEGACY"}
                    </span>
                    <StatusBadge status={badge(inv.status)} />
                  </div>
                  <p className="font-mono text-xs text-white/50">
                    {inv.label} · uses {inv.uses}/{inv.maxUses} · downloads {inv.downloads}
                    {inv.expiresAt ? ` · exp ${inv.expiresAt}` : ""}
                    {inv.redeemedAt ? ` · redeemed ${inv.redeemedAt} by ${inv.redeemedBy}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Link href={`/black-aurora/report/${inv.id}`} className={link}>REPORT</Link>
                    {!inv.revoked ? (
                      <button onClick={() => void revoke(inv.id)} className={link}>REVOKE</button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-white/30 p-4 space-y-4">
          <p className="font-mono text-xs tracking-widest text-white/50">HUB NODES / PODS ({pods.length})</p>
          <p className="font-mono text-xs text-white/30">Loopback, LAN or Tailscale (100.64/10, *.ts.net) URLs only. Health = live GET /api/aurora/node.</p>
          {pods.length === 0 ? <p className="font-mono text-xs text-white/30">No other nodes registered.</p> : null}
          <ul className="space-y-2">
            {pods.map((p) => (
              <li key={p.handle} className="border border-white/20 p-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <span className="text-white">{p.handle}</span>
                <span className="text-white/50 break-all">{p.url}</span>
                <span className="text-white/70">
                  {p.status.toUpperCase()}
                  {p.latencyMs != null ? ` · ${p.latencyMs}ms` : ""}
                  {p.detail ? ` · ${p.detail}` : ""}
                </span>
                {p.source === "file" ? (
                  <button onClick={() => void removePod(p.handle)} className={link}>REMOVE</button>
                ) : (
                  <span className="text-white/30">env</span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <input value={podHandle} onChange={(e) => setPodHandle(e.target.value)} placeholder="handle" className="bg-black border border-white/30 px-2 py-1 font-mono text-sm text-white rounded-none" />
            <input value={podUrl} onChange={(e) => setPodUrl(e.target.value)} placeholder="http://100.x.y.z:3100" className="flex-1 bg-black border border-white/30 px-2 py-1 font-mono text-sm text-white rounded-none" />
            <button onClick={() => void addPod()} disabled={!token} className={btn}>ADD NODE</button>
          </div>
        </section>
      </div>

      <TimestampFooter />
    </main>
  )
}
