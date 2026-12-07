"use client"

/**
 * /brain — brain-hemisphere runtime console.
 * Symbolic-first pool (SYMBOLIC_FAST) with real model fallback (TOKEN_FALLBACK) and write-back learning.
 * Built for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · pulse/Hz visual = metaphor, not cognition.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Brain, CheckCircle2, Cpu, Radio, RefreshCw, Send, Trash2, Zap, Activity } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { ConstellationPanel } from "@/components/brain/ConstellationPanel"
import { HarmonicPanel } from "@/components/brain/HarmonicPanel"

type Entry = {
  id: string
  glyph: string
  lane: string
  mode: string
  tier?: string
  query?: string
  answer?: string
  lesson: string
  source?: string
  provider?: string | null
  model?: string | null
  confidence?: number
  verified?: boolean
  hits?: number
  createdAtMs: number
  vectorIds?: string[]
}
type Decision = {
  atMs: number
  query: string
  badge: "SYMBOLIC_FAST" | "TOKEN_FALLBACK"
  state: string
  match: string
  similarity: number | null
  latencyMs: number
  provider: string | null
  model: string | null
  learned: boolean
  embedder: string | null
}
type Snapshot = {
  ok: boolean
  modelMode: string
  embedder: { id: string | null; reason: string }
  poolPath: string | null
  pool: { size: number; learned: number; depthLimit: number; maxLearned: number; entries: Entry[] }
  metrics: {
    asks: number
    symbolicHits: number
    exactHits: number
    semanticHits: number
    fallbacks: number
    modelAnswers: number
    modelUnavailable: number
    modelErrors: number
    writeBacks: number
    hitRate: number | null
    avgHitLatencyMs: number | null
    avgFallbackLatencyMs: number | null
    latencySavedMsEstimate: number | null
  }
  decisions: Decision[]
  events: Array<{ seq: number; type: string; atMs: number; [k: string]: unknown }>
  lanes: Array<{ id: string; mode: string; band: string; hz: number; description: string; drift: number }>
  pulse: { phase: number; constructive: boolean; phiBackoffMs: number; fibShard: number; tick: number }
}
type AskRes = {
  ok: boolean
  badge?: string
  state?: string
  answer?: string | null
  match?: string
  similarity?: number | null
  confidence?: number | null
  provider?: string | null
  model?: string | null
  latencyMs?: number
  learned?: boolean
  error?: string | null
}

function Badge({ b }: { b?: string | null }) {
  if (!b) return null
  const fast = b === "SYMBOLIC_FAST"
  return (
    <span
      className={`rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wide ${
        fast ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-amber-500/40 bg-amber-500/10 text-amber-300"
      }`}
    >
      {fast ? <Zap className="mr-1 inline h-3 w-3" /> : <Cpu className="mr-1 inline h-3 w-3" />}
      {b}
    </span>
  )
}

const fmtMs = (v: number | null | undefined) => (v == null ? "—" : `${v < 10 ? v.toFixed(2) : Math.round(v)} ms`)

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 font-mono text-lg text-zinc-100">{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-500">{hint}</div>}
    </div>
  )
}

/** Labelled visualizer of the PulseMath standing wave — metaphor only. */
function PulseVisualizer({ hz, constructive }: { hz: number; constructive: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext("2d")
    if (!ctx) return
    let raf = 0
    const start = performance.now()
    const draw = (now: number) => {
      const t = (now - start) / 1000
      const w = c.width
      const h = c.height
      ctx.clearRect(0, 0, w, h)
      ctx.strokeStyle = "rgba(255,255,255,0.08)"
      ctx.beginPath()
      ctx.moveTo(0, h / 2)
      ctx.lineTo(w, h / 2)
      ctx.stroke()
      // display frequency scaled down (hz/10) so the wave is readable; the math is PulseMath.standingWavePhase
      const shown = Math.max(0.2, hz / 10)
      ctx.strokeStyle = constructive ? "rgba(52,211,153,0.9)" : "rgba(251,191,36,0.9)"
      ctx.lineWidth = 2
      ctx.beginPath()
      for (let x = 0; x <= w; x += 2) {
        const phase = (2 * Math.PI * shown * t + (x / w) * 4 * Math.PI) % (2 * Math.PI)
        const y = h / 2 - Math.cos(phase) * (h / 2 - 6)
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [hz, constructive])
  return <canvas ref={ref} width={640} height={90} className="h-[90px] w-full rounded bg-black/70" />
}

export default function BrainPage() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [kotlin, setKotlin] = useState<{ ok: boolean; error?: string } | null>(null)
  const [query, setQuery] = useState("What does nmap -sV do?")
  const [lane, setLane] = useState("")
  const [res, setRes] = useState<AskRes | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // HUB_API_TOKEN (the brain surface always requires it). Held in memory only — never persisted.
  const [token, setToken] = useState("")

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/brain/runtime", { cache: "no-store", headers: headers() })
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setSnap(j)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [headers])

  useEffect(() => {
    void refresh()
    fetch("/api/brain?action=status", { cache: "no-store", headers: headers() })
      .then((r) => r.json())
      .then((j) => setKotlin({ ok: Boolean(j.ok), error: j.error }))
      .catch((e) => setKotlin({ ok: false, error: String(e) }))
    const t = setInterval(() => void refresh(), 4000)
    return () => clearInterval(t)
  }, [refresh, headers])

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    try {
      const r = await fetch("/api/brain/runtime", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
      })
      const j = await r.json()
      if (body.action === "ask") setRes(j)
      await refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const m = snap?.metrics
  const buildHz = snap?.lanes.find((l) => l.id === "build")?.hz ?? 10

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="Brain Hemisphere Runtime" />
        <main className="hub-shell-scroll ghost-grid-bg min-h-0 flex-1 overflow-auto p-4 space-y-4">
          <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-100/90">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-medium text-amber-200">Symbolic-first cache + real model fallback + write-back learning.</p>
                <p className="mt-1 text-xs text-amber-100/70">
                  SYMBOLIC_FAST = answered from the pool (exact or meaning-based match). TOKEN_FALLBACK = a real model call
                  (mode <span className="font-mono">{snap?.modelMode ?? "…"}</span>). Successful model answers are stored as{" "}
                  <em>unverified</em> until you confirm them. If no model is reachable you get{" "}
                  <span className="font-mono">model_unavailable</span> — never invented text. &quot;Hemispheres&quot;,
                  &quot;pulse&quot; and &quot;Hz&quot; are scheduling metaphors, not cognition. Sync Hold ·
                  lattice_sync: false.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button type="button" onClick={() => void refresh()} className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button type="button" onClick={() => void post({ action: "smoke" })} className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
              <Activity className="h-3.5 w-3.5" /> Smoke
            </button>
            <Link href="/ops/control-plane" className="ghost-btn inline-flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5" /> Control plane
            </Link>
            <Link href="/ops/compute?tab=pool" className="ghost-btn inline-flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5" /> Compute pool
            </Link>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Hub API token"
              autoComplete="off"
              className="w-40 rounded border border-zinc-700 bg-black px-2 py-1 text-xs text-zinc-200"
              title="HUB_API_TOKEN — kept in memory for this tab only"
            />
            <span className="ml-auto text-zinc-400">
              TS engine: <span className="text-emerald-300">in-process</span> · Kotlin engine:{" "}
              {kotlin == null ? "…" : kotlin.ok ? <span className="text-emerald-300">jar attached</span> : <span className="text-zinc-500" title={kotlin.error}>not attached</span>}
              {" · "}embedder: <span className="font-mono text-zinc-200">{snap?.embedder.id ?? "—"}</span>
            </span>
          </div>
          {err && <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-200">{err}</div>}

          {/* Ask */}
          <section className="rounded border border-[color:var(--ghost-line)] bg-black/60 p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm text-zinc-200">
              <Brain className="h-4 w-4 text-emerald-400" /> Ask the brain
            </div>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (query.trim()) void post({ action: "ask", query, ...(lane ? { lane } : {}) })
              }}
            >
              <input value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-[280px] flex-1 rounded border border-zinc-700 bg-black px-2 py-1.5 text-sm text-zinc-100" placeholder="Question…" />
              <select value={lane} onChange={(e) => setLane(e.target.value)} className="rounded border border-zinc-700 bg-black px-2 py-1.5 text-xs text-zinc-200">
                <option value="">any lane</option>
                {snap?.lanes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id}
                  </option>
                ))}
              </select>
              <button type="submit" className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
                <Send className="h-3.5 w-3.5" /> {busy ? "Thinking…" : "Ask"}
              </button>
            </form>
            {res && (
              <div className="rounded border border-zinc-800 bg-black/70 p-2 text-xs space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge b={res.badge} />
                  <span className="font-mono text-zinc-400">state={res.state}</span>
                  {res.match && res.match !== "none" && <span className="font-mono text-zinc-400">match={res.match}</span>}
                  {res.similarity != null && <span className="font-mono text-zinc-400">sim={res.similarity.toFixed(3)}</span>}
                  {res.confidence != null && <span className="font-mono text-zinc-400">conf={res.confidence}</span>}
                  <span className="font-mono text-zinc-400">{fmtMs(res.latencyMs)}</span>
                  {res.provider && <span className="font-mono text-zinc-500">{res.provider}/{res.model}</span>}
                  {res.learned && <span className="text-emerald-300">written back to pool</span>}
                </div>
                {res.answer ? (
                  <p className="whitespace-pre-wrap text-zinc-100">{res.answer}</p>
                ) : (
                  <p className="text-amber-300">No answer: {res.error ?? res.state}</p>
                )}
              </div>
            )}
          </section>

          {/* Metrics */}
          <section className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8">
            <Stat label="Asks" value={String(m?.asks ?? 0)} />
            <Stat label="Hit rate" value={m?.hitRate == null ? "—" : `${(m.hitRate * 100).toFixed(1)}%`} hint={`${m?.exactHits ?? 0} exact · ${m?.semanticHits ?? 0} semantic`} />
            <Stat label="Fallbacks" value={String(m?.fallbacks ?? 0)} hint={`${m?.modelAnswers ?? 0} answered · ${m?.modelUnavailable ?? 0} unavailable · ${m?.modelErrors ?? 0} err`} />
            <Stat label="Write-backs" value={String(m?.writeBacks ?? 0)} />
            <Stat label="Avg hit" value={fmtMs(m?.avgHitLatencyMs)} />
            <Stat label="Avg fallback" value={fmtMs(m?.avgFallbackLatencyMs)} />
            <Stat label="Latency saved" value={m?.latencySavedMsEstimate == null ? "—" : `${(m.latencySavedMsEstimate / 1000).toFixed(1)} s`} hint="estimate: hits × (fallback − hit)" />
            <Stat label="Pool" value={`${snap?.pool.size ?? 0}`} hint={`${snap?.pool.learned ?? 0} learned / max ${snap?.pool.maxLearned ?? "—"}`} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Decisions */}
            <section className="rounded border border-[color:var(--ghost-line)] bg-black/60 p-3">
              <h3 className="mb-2 text-xs uppercase tracking-wider text-zinc-400">Scheduler decisions</h3>
              <div className="max-h-[340px] overflow-auto space-y-1">
                {(snap?.decisions ?? []).length === 0 && <p className="text-xs text-zinc-500">No asks yet.</p>}
                {snap?.decisions.map((d, i) => (
                  <div key={i} className="rounded border border-zinc-800 bg-black/70 px-2 py-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge b={d.badge} />
                      <span className="font-mono text-zinc-500">{d.state}</span>
                      {d.match !== "none" && <span className="font-mono text-zinc-500">{d.match}{d.similarity != null ? ` ${d.similarity.toFixed(3)}` : ""}</span>}
                      <span className="font-mono text-zinc-500">{fmtMs(d.latencyMs)}</span>
                      {d.learned && <span className="text-emerald-400">+learned</span>}
                      <span className="ml-auto text-zinc-600">{new Date(d.atMs).toLocaleTimeString()}</span>
                    </div>
                    <div className="truncate text-zinc-300">{d.query}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Pulse + lanes */}
            <section className="rounded border border-[color:var(--ghost-line)] bg-black/60 p-3 space-y-2">
              <h3 className="text-xs uppercase tracking-wider text-zinc-400">
                Pulse loop <span className="normal-case text-amber-300/80">(visual metaphor — PulseMath standing wave, not cognition)</span>
              </h3>
              <PulseVisualizer hz={buildHz} constructive={snap?.pulse.constructive ?? true} />
              <div className="flex flex-wrap gap-3 font-mono text-[11px] text-zinc-400">
                <span>tick {snap?.pulse.tick ?? "—"}</span>
                <span>phase {snap ? snap.pulse.phase.toFixed(3) : "—"}</span>
                <span>{snap?.pulse.constructive ? "constructive" : "destructive"}</span>
                <span>φ-backoff {snap?.pulse.phiBackoffMs ?? "—"}ms</span>
                <span>fib shard {snap?.pulse.fibShard ?? "—"}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] md:grid-cols-4">
                {snap?.lanes.map((l) => (
                  <div key={l.id} className="rounded border border-zinc-800 px-2 py-1">
                    <div className="font-mono text-zinc-200">{l.id}</div>
                    <div className="text-zinc-500">
                      {l.mode} · {l.hz.toFixed(2)} Hz label
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Pool */}
          <section className="rounded border border-[color:var(--ghost-line)] bg-black/60 p-3">
            <h3 className="mb-2 text-xs uppercase tracking-wider text-zinc-400">
              Pool contents <span className="normal-case text-zinc-600">({snap?.poolPath ?? "in-memory"})</span>
            </h3>
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="p-1">tier</th>
                    <th className="p-1">question / glyph</th>
                    <th className="p-1">answer / lesson</th>
                    <th className="p-1">source</th>
                    <th className="p-1">conf</th>
                    <th className="p-1">hits</th>
                    <th className="p-1" />
                  </tr>
                </thead>
                <tbody>
                  {[...(snap?.pool.entries ?? [])].reverse().map((e) => (
                    <tr key={e.id} className="border-t border-zinc-900 align-top">
                      <td className="p-1 font-mono text-zinc-500">{e.tier}</td>
                      <td className="p-1 text-zinc-200">{e.query ?? `${e.glyph} (${e.lane}/${e.mode})`}</td>
                      <td className="p-1 text-zinc-400 max-w-[420px]">{(e.answer ?? e.lesson).slice(0, 220)}</td>
                      <td className="p-1 font-mono text-zinc-500">
                        {e.source}
                        {e.model ? ` · ${e.model}` : ""}
                        {e.verified ? <CheckCircle2 className="ml-1 inline h-3 w-3 text-emerald-400" /> : e.source === "model" ? <span className="ml-1 text-amber-400">unverified</span> : null}
                      </td>
                      <td className="p-1 font-mono text-zinc-400">{e.confidence ?? "—"}</td>
                      <td className="p-1 font-mono text-zinc-400">{e.hits ?? 0}</td>
                      <td className="p-1 whitespace-nowrap">
                        {e.source === "model" && !e.verified && (
                          <button type="button" className="ghost-btn mr-1 px-1.5 py-0.5 text-[10px]" onClick={() => void post({ action: "confirm", id: e.id })}>
                            confirm
                          </button>
                        )}
                        <button type="button" className="ghost-btn px-1.5 py-0.5 text-[10px]" onClick={() => void post({ action: "forget", id: e.id })} title="Remove from pool">
                          <Trash2 className="inline h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/60 p-3">
            <h3 className="mb-2 text-xs uppercase tracking-wider text-zinc-400">Corpus callosum bus (latest events)</h3>
            <div className="max-h-[220px] overflow-auto font-mono text-[11px] text-zinc-400 space-y-0.5">
              {snap?.events.map((e) => (
                <div key={e.seq}>
                  #{e.seq} {e.type} {JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => !["seq", "type", "atMs", "task", "symbol"].includes(k))))}
                </div>
              ))}
            </div>
          </section>
          <ConstellationPanel headers={headers} />
          <HarmonicPanel headers={headers} />
        </main>
      </div>
    </div>
  )
}
