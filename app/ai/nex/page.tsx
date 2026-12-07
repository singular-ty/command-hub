"use client"

/**
 * /nex — NEX agent console. Shows measured transcript and route traces only.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Activity, AlertTriangle, RefreshCw, Send } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import type { NexTurn } from "@/lib/nex"

const fmtTime = (ms: number | null | undefined) => (ms == null ? "—" : new Date(ms).toLocaleString())

export default function NexPage() {
  const [turns, setTurns] = useState<NexTurn[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState("")
  const [formMsg, setFormMsg] = useState<string | null>(null)
  // HUB_API_TOKEN — held in memory only, same pattern as /brain. Never persisted.
  const [token, setToken] = useState("")

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "content-type": "application/json" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch("/api/nex?limit=50", { cache: "no-store", headers: headers() })
      const data = (await r.json()) as { ok?: boolean; turns?: NexTurn[]; error?: string }
      if (!r.ok || data.ok === false) throw new Error(data.error || `http ${r.status}`)
      setTurns((data.turns ?? []).slice().reverse())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [headers])

  useEffect(() => {
    void load()
  }, [load])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    setFormMsg(null)
    try {
      const r = await fetch("/api/nex", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ action: "turn", text, privacy: "local-only" }),
      })
      const data = await r.json()
      if (!r.ok || data.ok === false) {
        setFormMsg(data.error || data.turn?.error || `http ${r.status}`)
      }
      setText("")
      await load()
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="OMEGA ENVOY" />
        <main className="mx-auto max-w-4xl space-y-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-zinc-500">
                <Activity className="h-3.5 w-3.5" /> OMEGA ENVOY
              </div>
              <h1 className="mt-1 text-2xl font-semibold text-zinc-100">Agent loop</h1>
              <p className="mt-2 max-w-3xl text-sm text-zinc-400">
                OMEGA ENVOY (alias: NEX) is the operator-facing identity layer, not a model. Each turn assembles measured
                context, picks a GhostRelay route class, may call registered tools, and records a
                route trace. Empty sources stay empty.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void load()} className="ghost-btn inline-flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
              <Link href="/ops/compute?tab=sigpod" className="ghost-btn">
                /sigpod
              </Link>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              <AlertTriangle className="h-4 w-4" /> {error}
            </div>
          )}

          <form onSubmit={submit} className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
            <label className="text-xs uppercase tracking-wider text-zinc-500">Operator request</label>
            <textarea
              className="mt-2 w-full rounded border border-zinc-700 bg-black/60 p-2 font-mono text-sm text-zinc-100"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ask OMEGA ENVOY. Default privacy is local-only."
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Hub API token"
                autoComplete="off"
                className="w-40 rounded border border-zinc-700 bg-black/60 px-2 py-1 text-xs text-zinc-200"
                title="HUB_API_TOKEN — kept in memory for this tab only"
              />
              <button type="submit" className="ghost-btn inline-flex items-center gap-1.5" disabled={busy || !text.trim()}>
                <Send className="h-3.5 w-3.5" /> Send
              </button>
              {formMsg && <span className="text-xs text-amber-300">{formMsg}</span>}
            </div>
          </form>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">Transcript and route traces</h2>
            {turns.length === 0 && <p className="text-xs text-zinc-500">No turns recorded yet.</p>}
            {turns.map((turn) => (
              <article key={turn.id} className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-[10px] uppercase tracking-wider text-zinc-500">
                  <span>{fmtTime(turn.at)}</span>
                  <span>
                    {turn.routeClass} · {turn.route?.outcome ?? "no route"} · {turn.model.name ?? "no model"}
                  </span>
                </div>
                <p className="mt-2 text-sm text-zinc-200">
                  <span className="text-zinc-500">Operator: </span>
                  {turn.request.text}
                </p>
                {turn.reply && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-100">
                    <span className="text-zinc-500">OMEGA ENVOY: </span>
                    {turn.reply}
                  </p>
                )}
                {turn.error && <p className="mt-2 text-sm text-amber-300">{turn.error}</p>}
                <dl className="mt-3 grid gap-1 font-mono text-[11px] text-zinc-400">
                  <div>route: {turn.route?.requestId ?? "—"} · {turn.route?.reason ?? "—"}</div>
                  <div>
                    provenance: node={turn.provenance.nodeId ?? "—"} transport={turn.provenance.transport ?? "—"}{" "}
                    sources={turn.provenance.contextSources.join(",") || "none"}
                  </div>
                  {turn.context.sources.map((s) => (
                    <div key={s.id}>
                      {s.id}: {s.available ? "available" : "unavailable"} — {s.note}
                    </div>
                  ))}
                  {turn.tools.map((t) => (
                    <div key={t.name}>
                      tool {t.name}: {t.status} — {t.detail}
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </section>
        </main>
      </div>
    </div>
  )
}
