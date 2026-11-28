"use client"

/**
 * /shdl — Singular/ty Harmonic Defense Layer runtime console (phases 1-4 + λ-tier optical ingest).
 * Shows ONLY values the runtime measured; anything without samples is shown as "not measured".
 * Built for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false.
 */

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertTriangle, CheckCircle2, RefreshCw, Send, ShieldCheck, XCircle } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { scopedHeaders } from "@/lib/client/scoped-token"

type Axis = { key: string; name: string; value: number | null; baseline: number; deviation: number | null; samples: number; source: string }
type Lane = {
  id: string
  purpose: string
  restricted: boolean
  driftMargin: number
  allowedTools: string[]
  observations: number
  calibrated: boolean
  calibrationProgress: string
  calibratedSpread: number | null
  currentDrift: number | null
  excess: number | null
  detected: boolean
  recenters: number
}
type Approval = { id: string; status: string; action: { kind: string; lane: string; tool?: string | null; text?: string | null }; reasons: string[]; createdAtMs: number; expiresAtMs: number }
type Snap = {
  ok: boolean
  embedder: { id: string; kind: string; reason: string }
  modelMode: string
  evidence: number
  lanes: Lane[]
  optical: {
    source: "not_measured" | "measured" | "fixture"
    rejected: number
    margin: number
    observation: null | { excess: number | null; detected: boolean; senderDetected: boolean; samples: number; optical: Record<string, unknown>; envelope: { type: string; nodeId: string; timestamp: string } }
  }
  sigma: { mode: { governor: string; blackframe: string }; stats: Record<string, number>; pending: Approval[] }
  ham6: { axes: Axis[]; A: number | null; D: number | null; maxAxis: string | null; status: string; measuredAxes: number; thresholds: { t1: number; t2: number } }
  fdce: { state: string; isolatedLanes: string[]; heldLanes: string[]; globalHold: boolean; learningFrozen: boolean; recheck: { needed: number; seen: number } | null; incidents: Array<{ id: number; cause: { ham6Status: string; lanes: string[]; maxAxis: string | null }; outcome: string | null }> }
  events: Array<{ seq: number; atMs: number; module: string; type: string; data: Record<string, unknown> }>
  maturity: Record<string, string>
}

const NM = <span className="text-zinc-500">not measured</span>
const f = (v: number | null | undefined, d = 3) => (v == null ? NM : <span className="font-mono">{v.toFixed(d)}</span>)
const statusTone: Record<string, string> = {
  STABLE: "text-emerald-300 border-emerald-500/40",
  DEGRADED: "text-amber-300 border-amber-500/40",
  CONTAIN: "text-red-300 border-red-500/40",
  NOT_MEASURED: "text-zinc-400 border-zinc-600",
}

function Ham6Hex({ axes }: { axes: Axis[] }) {
  const cx = 110
  const cy = 110
  const R = 85
  const pts = axes.map((a, i) => {
    const ang = -Math.PI / 2 + (i * Math.PI) / 3
    const r = a.value == null ? 0 : R * a.value
    return { a, x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang), lx: cx + (R + 16) * Math.cos(ang), ly: cy + (R + 16) * Math.sin(ang), ox: cx + R * Math.cos(ang), oy: cy + R * Math.sin(ang) }
  })
  const measured = pts.filter((p) => p.a.value != null)
  return (
    <svg viewBox="0 0 220 220" className="h-56 w-56">
      <polygon points={pts.map((p) => `${p.ox},${p.oy}`).join(" ")} fill="none" stroke="rgba(255,255,255,0.15)" />
      {pts.map((p) => (
        <line key={p.a.key} x1={cx} y1={cy} x2={p.ox} y2={p.oy} stroke="rgba(255,255,255,0.08)" />
      ))}
      {measured.length >= 3 && <polygon points={measured.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(52,211,153,0.15)" stroke="rgba(52,211,153,0.8)" />}
      {measured.map((p) => (
        <circle key={p.a.key} cx={p.x} cy={p.y} r={3} fill="rgb(52,211,153)" />
      ))}
      {pts.map((p) => (
        <text key={p.a.key} x={p.lx} y={p.ly} textAnchor="middle" dominantBaseline="middle" fontSize="10" fill={p.a.value == null ? "#71717a" : "#e4e4e7"}>
          {p.a.key}
        </text>
      ))}
    </svg>
  )
}

export default function ShdlPage() {
  const [snap, setSnap] = useState<Snap | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [token, setToken] = useState("") // HUB_API_TOKEN, memory only
  const [query, setQuery] = useState("What does nmap -sV do?")
  const [lane, setLane] = useState("")
  const [res, setRes] = useState<Record<string, unknown> | null>(null)
  const [busy, setBusy] = useState(false)

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/shdl", { cache: "no-store", headers: headers() })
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
    const t = setInterval(() => void refresh(), 3000)
    return () => clearInterval(t)
  }, [refresh])

  async function post(url: string, body: Record<string, unknown>, keep = false) {
    // N6: approvals and containment overrides need the approver credential, not the hub token.
    const needsApprover =
      url === "/api/shdl/approvals" ||
      (url === "/api/shdl/fdce" && body.action === "release") ||
      (url === "/api/shdl/ham6" && body.action === "reset") ||
      (url === "/api/shdl/lanes" && body.action === "recenter")
    const h = needsApprover ? scopedHeaders("approve") : headers()
    if (!h) return
    setBusy(true)
    try {
      const r = await fetch(url, { method: "POST", headers: h, body: JSON.stringify(body) })
      const j = await r.json()
      if (keep) setRes(j)
      await refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const h = snap?.ham6
  const brain = (res?.brain ?? null) as null | { answer?: string | null; badge?: string; state?: string; withheld?: string[] }

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="SHDL Runtime" />
        <main className="hub-shell-scroll ghost-grid-bg min-h-0 flex-1 overflow-auto space-y-4 p-4">
          <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100/80">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p>
                Live values only. C³-L lanes + measured drift, ΣC²-L policy envelope with Commander approvals, HAM-6 integrity vector from
                real hub signals, FDCE containment. Any axis without samples reads <em>not measured</em>. RFTL, harmonic encoding and the
                λ-tier / Photon-Qudit hardware are DESIGNED, not built; the Photon-Qudit software layer is BUILT+TESTED as a classical simulation (<Link href="/shdl/photon-qudit" className="underline">open console</Link>). HOLD_VYRNA_UNSYNC · lattice_sync: false.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button type="button" className="ghost-btn inline-flex items-center gap-1.5" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button type="button" className="ghost-btn" onClick={() => void post("/api/shdl/ham6", { action: "probe" })} disabled={busy}>
              Probe transport
            </button>
            <button type="button" className="ghost-btn" onClick={() => void post("/api/shdl/ham6", { action: "calibrate" })} disabled={busy}>
              Calibrate HAM-6 baseline
            </button>
            <button type="button" className="ghost-btn" onClick={() => void post("/api/shdl/fdce", { action: "run" })} disabled={busy}>
              Step FDCE
            </button>
            {snap && snap.fdce.state !== "NORMAL" && (
              <button type="button" className="ghost-btn border-red-500/40 text-red-300" onClick={() => void post("/api/shdl/fdce", { action: "release" })} disabled={busy}>
                Commander release
              </button>
            )}
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Hub API token"
              autoComplete="off"
              className="w-40 rounded border border-zinc-700 bg-black px-2 py-1 text-xs text-zinc-200"
            />
            <span className="ml-auto text-zinc-400">
              drift embedder <span className="font-mono text-zinc-200">{snap?.embedder.id ?? "—"}</span> · model{" "}
              <span className="font-mono text-zinc-200">{snap?.modelMode ?? "—"}</span> · governor{" "}
              <span className="font-mono text-zinc-200">{snap?.sigma.mode.governor ?? "—"}</span>
            </span>
          </div>
          {err && <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-200">{err}</div>}

          <section className="grid gap-4 lg:grid-cols-[auto_1fr]">
            <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
              <div className="mb-1 flex items-center justify-between text-xs uppercase tracking-wider text-zinc-500">
                HAM-6
                <span className={`rounded border px-1.5 py-0.5 font-mono ${statusTone[h?.status ?? "NOT_MEASURED"]}`}>{h?.status ?? "—"}</span>
              </div>
              {h && <Ham6Hex axes={h.axes} />}
              <div className="text-xs text-zinc-400">
                A {f(h?.A)} · D {f(h?.D)} · worst {h?.maxAxis ?? "—"} · measured {h?.measuredAxes ?? 0}/6
              </div>
            </div>
            <div className="overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
              <table className="w-full text-xs">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th className="py-1">Axis</th>
                    <th>Value</th>
                    <th>Baseline</th>
                    <th>Deviation</th>
                    <th>Samples</th>
                    <th>Measured from</th>
                  </tr>
                </thead>
                <tbody>
                  {h?.axes.map((a) => (
                    <tr key={a.key} className="border-t border-zinc-800">
                      <td className="py-1 font-mono">
                        {a.key} {a.name}
                      </td>
                      <td>{f(a.value)}</td>
                      <td className="font-mono">{a.baseline.toFixed(3)}</td>
                      <td>{f(a.deviation)}</td>
                      <td className="font-mono">{a.samples}</td>
                      <td className="text-zinc-400">{a.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 text-[10px] text-zinc-500">
                STABLE D &lt; {h?.thresholds.t1} · DEGRADED &lt; {h?.thresholds.t2} · CONTAIN ≥ {h?.thresholds.t2}
              </div>
            </div>
          </section>

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
            <div className="mb-2 text-xs uppercase tracking-wider text-zinc-500">Ask through SHDL → brain-hemisphere</div>
            <div className="flex flex-wrap gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-[280px] flex-1 rounded border border-zinc-700 bg-black px-2 py-1 text-sm" />
              <select value={lane} onChange={(e) => setLane(e.target.value)} className="rounded border border-zinc-700 bg-black px-2 py-1 text-sm">
                <option value="">auto lane (C³-L classifier)</option>
                {snap?.lanes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id}
                  </option>
                ))}
              </select>
              <button type="button" className="ghost-btn inline-flex items-center gap-1.5" disabled={busy || !query.trim()} onClick={() => void post("/api/shdl/ask", { query, lane: lane || undefined }, true)}>
                <Send className="h-3.5 w-3.5" /> Ask
              </button>
            </div>
            {res && (
              <div className="mt-2 space-y-1 text-xs">
                <div className="text-zinc-400">
                  stage <span className="font-mono text-zinc-100">{String(res.stage)}</span> · lane{" "}
                  <span className="font-mono text-zinc-100">{String((res.lane as { lane?: string } | null)?.lane ?? "—")}</span> · policy{" "}
                  <span className="font-mono text-zinc-100">{((res.policy as Array<{ decision: string }>) || []).map((p) => p.decision).join(" + ") || "—"}</span>
                  {brain?.badge ? (
                    <>
                      {" "}
                      · <span className="font-mono">{brain.badge}</span> / {brain.state}
                    </>
                  ) : null}
                  {res.learningFrozen ? <span className="text-amber-300"> · write-back frozen by FDCE</span> : null}
                </div>
                {typeof res.approvalId === "string" && <div className="text-amber-300">Commander approval required: {res.approvalId}</div>}
                {brain?.withheld && <div className="text-red-300">Answer withheld: {brain.withheld.join(", ")}</div>}
                {brain?.answer && <div className="whitespace-pre-wrap rounded bg-zinc-900/60 p-2 text-zinc-100">{brain.answer}</div>}
                {typeof res.correctiveContext === "string" && <div className="text-zinc-400">Corrective context: {res.correctiveContext}</div>}
              </div>
            )}
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
              <div className="mb-2 text-xs uppercase tracking-wider text-zinc-500">C³-L lanes (drift = 1 − cosine to calibrated centroid)</div>
              <table className="w-full text-xs">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th>Lane</th>
                    <th>Calibration</th>
                    <th>Spread</th>
                    <th>Drift</th>
                    <th>Excess / margin</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {snap?.lanes.map((l) => (
                    <tr key={l.id} className="border-t border-zinc-800">
                      <td className="py-1 font-mono" title={`${l.purpose} · tools: ${l.allowedTools.join(", ")}`}>
                        {l.id}
                        {l.restricted && <span className="ml-1 text-amber-300">restricted</span>}
                      </td>
                      <td className="text-zinc-400">
                        {l.calibrationProgress} ({l.observations} obs)
                      </td>
                      <td>{f(l.calibratedSpread)}</td>
                      <td className={l.detected ? "text-red-300" : ""}>{f(l.currentDrift)}</td>
                      <td>
                        {f(l.excess)} / <span className="font-mono">{l.driftMargin.toFixed(2)}</span>
                      </td>
                      <td>
                        <button type="button" className="text-[10px] text-zinc-400 underline" onClick={() => void post("/api/shdl/lanes", { action: "recenter", lane: l.id })}>
                          recenter
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-4">
              <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs">
                <div className="mb-2 uppercase tracking-wider text-zinc-500">FDCE</div>
                <div>
                  state <span className="font-mono text-zinc-100">{snap?.fdce.state ?? "—"}</span>
                  {snap?.fdce.recheck && (
                    <span className="text-zinc-400">
                      {" "}
                      · recheck evidence {snap.fdce.recheck.seen}/{snap.fdce.recheck.needed}
                    </span>
                  )}
                </div>
                <div className="text-zinc-400">
                  isolated {snap?.fdce.isolatedLanes.join(", ") || "none"} · held {snap?.fdce.heldLanes.join(", ") || "none"}
                  {snap?.fdce.globalHold ? " · GLOBAL HOLD" : ""}
                  {snap?.fdce.learningFrozen ? " · learning frozen everywhere" : ""}
                </div>
                <div className="mt-1 text-zinc-500">
                  incidents:{" "}
                  {snap?.fdce.incidents.length
                    ? snap.fdce.incidents.slice(0, 5).map((i) => `#${i.id} ${i.cause.ham6Status}${i.cause.lanes.length ? ` [${i.cause.lanes.join(",")}]` : ""} → ${i.outcome}`).join(" · ")
                    : "none"}
                </div>
              </div>

              <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs">
                <div className="mb-2 uppercase tracking-wider text-zinc-500">ΣC²-L approvals</div>
                {!snap?.sigma.pending.length && <div className="text-zinc-500">No pending Commander approvals.</div>}
                {snap?.sigma.pending.map((a) => (
                  <div key={a.id} className="flex items-center gap-2 border-t border-zinc-800 py-1">
                    <span className="font-mono text-zinc-300">{a.action.kind}</span>
                    <span className="text-zinc-400">
                      {a.action.lane} · {a.action.tool ?? ""} · {a.reasons.join(", ")}
                    </span>
                    <button type="button" className="ml-auto text-emerald-300" title="approve" onClick={() => void post("/api/shdl/approvals", { id: a.id, decision: "approve" })}>
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                    <button type="button" className="text-red-300" title="reject" onClick={() => void post("/api/shdl/approvals", { id: a.id, decision: "reject" })}>
                      <XCircle className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <div className="mt-1 text-zinc-500">
                  {snap ? Object.entries(snap.sigma.stats).map(([k, v]) => `${k} ${v}`).join(" · ") : ""}
                </div>
              </div>

              <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs">
                <div className="mb-2 uppercase tracking-wider text-zinc-500">λ-tier optical channel</div>
                {snap?.optical.source === "not_measured" || !snap?.optical.observation ? (
                  <div className="text-zinc-500">
                    not measured — no sensor has sent a valid optical drift message (Phase 9 hardware is DESIGNED, not built). Rejected messages:{" "}
                    {snap?.optical.rejected ?? 0}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <div>
                      source <span className="font-mono">{snap.optical.source}</span> · node {snap.optical.observation.envelope.nodeId} ·{" "}
                      {snap.optical.observation.envelope.type}
                    </div>
                    <div>
                      excess {f(snap.optical.observation.excess)} / margin {snap.optical.margin} · detected {String(snap.optical.observation.detected)} (sender{" "}
                      {String(snap.optical.observation.senderDetected)})
                    </div>
                    <div className="font-mono text-zinc-400">{JSON.stringify(snap.optical.observation.optical)}</div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs">
            <div className="mb-2 flex items-center gap-2 uppercase tracking-wider text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5" /> Event log ({snap?.evidence ?? 0} requests processed)
            </div>
            <div className="max-h-72 space-y-0.5 overflow-auto font-mono">
              {snap?.events.map((e) => (
                <div key={e.seq} className="text-zinc-400">
                  <span className="text-zinc-600">{new Date(e.atMs).toLocaleTimeString()}</span> <span className="text-zinc-200">{e.module}</span> {e.type}{" "}
                  <span className="text-zinc-500">{JSON.stringify(e.data).slice(0, 180)}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 text-[10px] text-zinc-500">
              {snap ? Object.entries(snap.maturity).map(([k, v]) => `${k}: ${v}`).join(" · ") : ""} · Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}
