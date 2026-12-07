"use client"

/**
 * Invites & Pods → EXTERNAL DROP. Mints invites on the Vercel drop site (never on this laptop):
 * the recipient downloads a CI-built, Sigstore-signed bundle from a private blob via a 5-minute link.
 * Link and code are shown separately so they can go out on different channels.
 */
import { useCallback, useState } from "react"

type ExtInvite = {
  id: string
  label: string
  createdAt: string
  expiresAt: string
  maxUses: number
  uses: number
  revoked: boolean
  status: "active" | "exhausted" | "expired" | "revoked" | "locked"
  audit: Array<{ at: string; action: string; ip?: string; ua?: string; detail?: string }>
}
type Release = { releaseId: string; commit: string; ref: string; runUrl: string } | null

const field = "w-full bg-black border border-white/30 px-3 py-2 font-mono text-sm text-white focus:border-white focus:outline-none rounded-none"
const btn = "border border-white px-4 py-2 font-mono text-xs tracking-widest text-white hover:bg-white hover:text-black disabled:opacity-40 rounded-none"

export function ExternalDropPanel({ headers }: { headers: () => Record<string, string> }) {
  const [rows, setRows] = useState<ExtInvite[]>([])
  const [release, setRelease] = useState<Release>(null)
  const [dropUrl, setDropUrl] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [label, setLabel] = useState("")
  const [ttlHours, setTtlHours] = useState("48")
  const [minted, setMinted] = useState<{ link: string; code: string; id: string } | null>(null)

  const load = useCallback(async () => {
    setError("")
    const r = await fetch("/api/black-aurora/external", { headers: headers(), cache: "no-store" })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.ok) {
      setError(d.error || d.message || `external drop: HTTP ${r.status}`)
      return
    }
    setRows(d.invites || [])
    setRelease(d.release || null)
    setDropUrl(d.dropUrl || null)
  }, [headers])

  async function mint() {
    setBusy(true)
    setError("")
    setMinted(null)
    try {
      const r = await fetch("/api/black-aurora/external", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ action: "create", label: label || "external", ttlHours: Number(ttlHours) || 48, maxUses: 1 }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.ok) setError(d.error || `mint failed: HTTP ${r.status}`)
      else {
        setMinted({ link: d.link, code: d.code, id: d.invite.id })
        setLabel("")
        void load()
      }
    } finally {
      setBusy(false)
    }
  }

  async function revoke(id: string) {
    setBusy(true)
    try {
      const r = await fetch("/api/black-aurora/external", { method: "POST", headers: headers(), body: JSON.stringify({ action: "revoke", id }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.ok) setError(d.error || `revoke failed: HTTP ${r.status}`)
      void load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="border border-white/30 p-4 space-y-4">
      <p className="font-mono text-xs tracking-widest text-white/50">EXTERNAL DROP (VERCEL) — MINT EXTERNAL INVITE</p>
      <p className="font-mono text-xs text-white/30">
        Recipient never touches this laptop: CI-built, signed bundle on a private blob; single-use code; 5-minute download links.
        {dropUrl ? <> Site: <a className="underline underline-offset-4" href={dropUrl} target="_blank" rel="noreferrer">{dropUrl}</a></> : null}
      </p>
      <p className="font-mono text-xs text-white/40">
        RELEASE: {release ? <>{release.releaseId} · {release.commit.slice(0, 12)} · <a className="underline" href={release.runUrl} target="_blank" rel="noreferrer">CI run</a></> : "— (none loaded / none published)"}
      </p>
      <div className="grid md:grid-cols-3 gap-3">
        <input className={field} placeholder="label (who it's for)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <input className={field} placeholder="expires in hours" value={ttlHours} onChange={(e) => setTtlHours(e.target.value)} />
        <div className="flex gap-2">
          <button className={btn} disabled={busy} onClick={() => void mint()}>MINT EXTERNAL INVITE</button>
          <button className={btn} disabled={busy} onClick={() => void load()}>LOAD</button>
        </div>
      </div>
      {error ? <p className="font-mono text-xs text-white/80">{error}</p> : null}
      {minted ? (
        <div className="border border-white p-3 space-y-2">
          <p className="font-mono text-xs tracking-widest text-white/60">SEND THESE SEPARATELY (CODE IS SHOWN ONCE)</p>
          <p className="font-mono text-xs text-white/50">LINK</p>
          <p className="font-mono text-sm text-white break-all select-all">{minted.link}</p>
          <p className="font-mono text-xs text-white/50">CODE</p>
          <p className="font-mono text-2xl tracking-[0.4em] text-white select-all">{minted.code}</p>
          <button className={btn} onClick={() => setMinted(null)}>HIDE</button>
        </div>
      ) : null}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="border border-white/20 p-2 font-mono text-xs text-white/70 space-y-1">
            <div className="flex flex-wrap gap-3 items-center">
              <span className="text-white">{r.id}</span>
              <span>{r.label}</span>
              <span>{r.status.toUpperCase()}</span>
              <span>uses {r.uses}/{r.maxUses}</span>
              <span>exp {r.expiresAt.replace("T", " ").slice(0, 16)}Z</span>
              {r.status === "active" || r.status === "exhausted" ? (
                <button className={btn} disabled={busy} onClick={() => void revoke(r.id)}>REVOKE</button>
              ) : null}
            </div>
            {r.audit.filter((a) => a.action !== "minted").slice(-4).map((a, i) => (
              <div key={i} className="text-white/40">{a.at.replace("T", " ").slice(0, 19)}Z {a.action} {a.ip || ""} {a.ua ? `· ${a.ua.slice(0, 60)}` : ""} {a.detail ? `· ${a.detail}` : ""}</div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}
