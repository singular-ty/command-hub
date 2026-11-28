"use client"

/**
 * /glyphsnap — capture the operator's own hand-drawn sigils for Σ3D-SYMTRAIN / SIGIL2VEC.
 * Pen / touch / mouse via Pointer Events (works on phones; touch-action: none on the canvas).
 * Starts empty: no sample drawings are ever pre-filled. Training runs only after an explicit
 * Commander approval; identify only uses a SHA-256-verified trained pack.
 * Built for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { scopedHeaders } from "@/lib/client/scoped-token"

type Point = [number, number, number, number]
type Stroke = { pointerType: string; points: Point[] }
type CaptureSummary = { id: string; label: string; createdAt: string; strokeCount: number; pointCount: number; png64Sha256: string; thumb?: string; verified: boolean }
type Job = {
  id: string
  status: string
  createdAt: number
  datasetSha256: string
  labels: string[]
  perClassCounts: Record<string, number>
  minPerClass: number
  runId: string | null
  error: string | null
  result: Record<string, any> | null
}
type Status = {
  ok: boolean
  error?: string
  labels: { defaults: string[]; custom: string[]; all: string[] }
  captures: CaptureSummary[]
  datasetSha256: string
  readiness: { ready: boolean; reasons: string[]; counts: Record<string, number>; minimum: number; total: number; unverified: number }
  jobs: Job[]
  approval: { action: string }
  engines: { found: boolean; dir: string | null; python: string; deps: { ok: boolean; detail: string } | null }
  latestCapturePack: string | null
}

const SESSION_ID = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())

export default function GlyphSnapPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const strokesRef = useRef<Stroke[]>([])
  const activeRef = useRef<{ id: number; start: number; stroke: Stroke } | null>(null)
  const [size, setSize] = useState(360)
  const [strokeCount, setStrokeCount] = useState(0)
  const [label, setLabel] = useState<string>("")
  const [customLabel, setCustomLabel] = useState("")
  const [status, setStatus] = useState<Status | null>(null)
  const [msg, setMsg] = useState<string>("")
  const [hubToken, setHubToken] = useState("")
  const [mode, setMode] = useState<"capture" | "identify">("capture")
  const [identify, setIdentify] = useState<Record<string, any> | null>(null)
  const [trainLabels, setTrainLabels] = useState<string[]>([])
  const [minPerClass, setMinPerClass] = useState(20)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    try {
      setHubToken(sessionStorage.getItem("glyphsnap_hub_token") || "")
    } catch {
      /* storage blocked */
    }
  }, [])

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "content-type": "application/json" }
    if (hubToken) h.authorization = `Bearer ${hubToken}`
    return h
  }, [hubToken])

  const refresh = useCallback(async () => {
    const r = await fetch(`/api/glyphsnap?minPerClass=${minPerClass}&probe=1`, { headers: headers(), cache: "no-store" })
    const j = await r.json().catch(() => ({ ok: false, error: `http ${r.status}` }))
    if (!j.ok) {
      setMsg(`Status: ${j.error || r.status}${j.detail ? ` (${j.detail})` : ""}`)
      return
    }
    setStatus(j)
  }, [headers, minPerClass])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!status?.jobs.some((j) => j.status === "running")) return
    const t = setInterval(refresh, 3000)
    return () => clearInterval(t)
  }, [status, refresh])

  // Square canvas sized to the container (phone-friendly), crisp on high-DPR screens.
  useEffect(() => {
    const fit = () => {
      const w = Math.min(wrapRef.current?.clientWidth || 360, 480)
      setSize(Math.max(240, Math.floor(w)))
    }
    fit()
    window.addEventListener("resize", fit)
    return () => window.removeEventListener("resize", fit)
  }, [])

  const redraw = useCallback(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const ctx = c.getContext("2d")
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = "#05070a"
    ctx.fillRect(0, 0, size, size)
    ctx.strokeStyle = "#1f2937"
    ctx.lineWidth = 1
    ctx.strokeRect(size * 0.1, size * 0.1, size * 0.8, size * 0.8)
    ctx.strokeStyle = "#67e8f9"
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    for (const s of [...strokesRef.current, ...(activeRef.current ? [activeRef.current.stroke] : [])]) {
      ctx.beginPath()
      s.points.forEach(([x, y, , p], i) => {
        ctx.lineWidth = 3 + 4 * p
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1])
      ctx.stroke()
    }
  }, [size])

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = size * dpr
    c.height = size * dpr
    redraw()
  }, [size, redraw])

  const pt = (e: PointerEvent | React.PointerEvent, start: number): Point => {
    const r = canvasRef.current!.getBoundingClientRect()
    const pressure = e.pressure && e.pressure > 0 ? e.pressure : 0.5
    return [e.clientX - r.left, e.clientY - r.top, Math.max(0, performance.now() - start), pressure]
  }

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    canvasRef.current?.setPointerCapture(e.pointerId)
    const start = performance.now()
    activeRef.current = { id: e.pointerId, start, stroke: { pointerType: e.pointerType || "unknown", points: [pt(e, start)] } }
    redraw()
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = activeRef.current
    if (!a || a.id !== e.pointerId) return
    e.preventDefault()
    const native = e.nativeEvent as PointerEvent
    const evs = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [native]
    for (const ev of evs.length ? evs : [native]) a.stroke.points.push(pt(ev, a.start))
    redraw()
  }
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = activeRef.current
    if (!a || a.id !== e.pointerId) return
    strokesRef.current = [...strokesRef.current, a.stroke]
    activeRef.current = null
    setStrokeCount(strokesRef.current.length)
    redraw()
  }

  const clear = () => {
    strokesRef.current = []
    activeRef.current = null
    setStrokeCount(0)
    setIdentify(null)
    redraw()
  }
  const undo = () => {
    strokesRef.current = strokesRef.current.slice(0, -1)
    setStrokeCount(strokesRef.current.length)
    redraw()
  }

  const capturePayload = (lbl: string) => ({
    label: lbl,
    canvas: { w: size, h: size },
    strokes: strokesRef.current,
    device: { dpr: window.devicePixelRatio || 1, viewport: { w: window.innerWidth, h: window.innerHeight } },
    sessionId: SESSION_ID,
  })

  const post = async (body: Record<string, unknown>) => {
    const r = await fetch("/api/glyphsnap", { method: "POST", headers: headers(), body: JSON.stringify(body) })
    return r.json().catch(() => ({ ok: false, error: `http ${r.status}` }))
  }

  const save = async () => {
    if (!label) return setMsg("Pick a label first.")
    if (!strokesRef.current.length) return setMsg("Draw something first.")
    setBusy(true)
    const j = await post({ action: "save_capture", capture: capturePayload(label) })
    setBusy(false)
    if (!j.ok) return setMsg(`Not saved: ${j.error}`)
    setMsg(`Saved ${j.capture.label} · png64 sha256 ${j.capture.files.png64.sha256.slice(0, 12)}…`)
    clear()
    refresh()
  }

  const runIdentify = async () => {
    if (!strokesRef.current.length) return setMsg("Draw something to identify.")
    setBusy(true)
    const j = await post({ action: "identify", capture: capturePayload("") })
    setBusy(false)
    setIdentify(j)
  }

  const addCustom = async () => {
    const j = await post({ action: "add_label", label: customLabel })
    if (!j.ok) return setMsg(`Label not added: ${j.error}`)
    setLabel(customLabel.trim())
    setCustomLabel("")
    refresh()
  }

  const del = async (id: string) => {
    if (!confirm("Delete this capture from your dataset?")) return
    const j = await post({ action: "delete_capture", id })
    if (!j.ok) setMsg(`Delete failed: ${j.error}`)
    refresh()
  }

  const requestTrain = async () => {
    const j = await post({ action: "request_train", labels: trainLabels.length ? trainLabels : undefined, minPerClass })
    setMsg(j.ok ? `Job ${j.job.id} is waiting for your approval.` : `Not queued: ${j.error}`)
    refresh()
  }

  const approveAndRun = async (job: Job) => {
    if (!confirm(`Approve CPU training job ${job.id} on ${Object.values(job.perClassCounts).reduce((a, b) => a + b, 0)} captures?`)) return
    const mintHeaders = scopedHeaders("mint")
    if (!mintHeaders) return setMsg("Approval token not issued: HUB_MINT_TOKEN required")
    const t = await fetch("/api/commander/token", {
      method: "POST",
      headers: mintHeaders,
      body: JSON.stringify({ action: status?.approval.action || "glyphsnap train", target: `glyphsnap-job:${job.id}`, ref: job.datasetSha256 }),
    }).then((r) => r.json().catch(() => ({ ok: false, error: `http ${r.status}` })))
    if (!t.ok) return setMsg(`Approval token not issued: ${t.error}`)
    const j = await post({ action: "run_train", jobId: job.id, commanderToken: t.token })
    setMsg(j.ok ? `Job ${job.id} running.` : `Not started: ${j.error}`)
    refresh()
  }

  const reject = async (job: Job) => {
    await post({ action: "reject_train", jobId: job.id })
    refresh()
  }

  const counts = status?.readiness.counts || {}
  const thumbs = new Map((status?.captures || []).map((c) => [c.id, c.thumb]))

  return (
    <div className="flex h-screen bg-black text-zinc-100">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header title="GlyphSnap" subtitle="Capture your own hand-drawn sigils → SYMTRAIN / SIGIL2VEC" />
        <main className="flex-1 overflow-y-auto p-3 md:p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="password"
              placeholder="Hub token (session only)"
              value={hubToken}
              onChange={(e) => {
                setHubToken(e.target.value)
                try {
                  sessionStorage.setItem("glyphsnap_hub_token", e.target.value)
                } catch {
                  /* ignore */
                }
              }}
              className="w-48 rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
            />
            <button onClick={refresh} className="rounded border border-zinc-700 px-2 py-1">Refresh</button>
            <span className={status?.engines.found ? "text-emerald-400" : "text-amber-400"}>
              engines: {status ? (status.engines.found ? status.engines.dir : "not found (set SYMTRAIN_ENGINES_DIR)") : "…"}
            </span>
            {status?.engines.deps && (
              <span className={status.engines.deps.ok ? "text-emerald-400" : "text-amber-400"}>python: {status.engines.deps.ok ? "ok" : status.engines.deps.detail}</span>
            )}
          </div>
          {msg && <div className="mb-3 rounded border border-zinc-700 bg-zinc-900 p-2 text-sm">{msg}</div>}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,480px)_1fr]">
            <section ref={wrapRef} className="space-y-3">
              <div className="flex gap-2 text-sm">
                {(["capture", "identify"] as const).map((m) => (
                  <button key={m} onClick={() => setMode(m)} className={`rounded px-3 py-1 ${mode === m ? "bg-cyan-600 text-black" : "border border-zinc-700"}`}>
                    {m === "capture" ? "Capture" : "Identify"}
                  </button>
                ))}
              </div>
              <canvas
                ref={canvasRef}
                style={{ width: size, height: size, touchAction: "none" }}
                className="rounded border border-zinc-700"
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              />
              <div className="flex flex-wrap gap-2 text-sm">
                <button onClick={undo} disabled={!strokeCount} className="rounded border border-zinc-700 px-3 py-1 disabled:opacity-40">Undo</button>
                <button onClick={clear} disabled={!strokeCount} className="rounded border border-zinc-700 px-3 py-1 disabled:opacity-40">Clear</button>
                {mode === "capture" ? (
                  <button onClick={save} disabled={busy || !strokeCount || !label} className="rounded bg-cyan-600 px-3 py-1 text-black disabled:opacity-40">
                    Save as {label || "…"}
                  </button>
                ) : (
                  <button onClick={runIdentify} disabled={busy || !strokeCount} className="rounded bg-cyan-600 px-3 py-1 text-black disabled:opacity-40">Identify</button>
                )}
                <span className="self-center text-xs text-zinc-500">{strokeCount} stroke(s)</span>
              </div>

              {mode === "capture" && (
                <div>
                  <div className="mb-1 text-xs uppercase text-zinc-500">Label</div>
                  <div className="flex flex-wrap gap-1">
                    {(status?.labels.all || []).map((l) => (
                      <button key={l} onClick={() => setLabel(l)} className={`min-w-10 rounded border px-2 py-1 text-lg ${label === l ? "border-cyan-400 bg-cyan-900/40" : "border-zinc-700"}`}>
                        {l}
                        <span className="ml-1 text-[10px] text-zinc-500">{counts[l] ?? 0}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Custom label" maxLength={64} className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm" />
                    <button onClick={addCustom} disabled={!customLabel.trim()} className="rounded border border-zinc-700 px-3 py-1 text-sm disabled:opacity-40">Add</button>
                  </div>
                </div>
              )}

              {mode === "identify" && identify && (
                <div className="rounded border border-zinc-700 p-3 text-sm">
                  {identify.ok ? (
                    <>
                      <div className="mb-1 text-xs text-zinc-400">
                        Pack {identify.pack?.runId} · {identify.badge} · data: {identify.pack?.datasetSource}
                        {identify.pack?.datasetSource !== "glyphsnap_captures" && " (printed procedural glyphs, not your drawings)"}
                      </div>
                      {identify.top?.map((t: any) => (
                        <div key={t.label} className="flex items-center gap-2">
                          <span className="w-16 text-lg">{t.label}</span>
                          <div className="h-2 flex-1 rounded bg-zinc-800">
                            <div className="h-2 rounded bg-cyan-500" style={{ width: `${Math.round(t.prob * 100)}%` }} />
                          </div>
                          <span className="w-14 text-right font-mono text-xs">{(t.prob * 100).toFixed(1)}%</span>
                        </div>
                      ))}
                      {identify.neighbors?.length > 0 && (
                        <div className="mt-2 flex gap-2">
                          {identify.neighbors.map((n: any) => (
                            <div key={n.id} className="text-center text-[10px] text-zinc-400">
                              {thumbs.get(n.id) && <img src={thumbs.get(n.id)} alt={n.label} width={48} height={48} className="rounded border border-zinc-700" />}
                              {n.label} · {n.cosine.toFixed(3)}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-amber-400">Identify unavailable: {identify.error}{identify.detail ? ` (${JSON.stringify(identify.detail).slice(0, 200)})` : ""}</div>
                  )}
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div className="rounded border border-zinc-800 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Per-class counts</h2>
                  <label className="text-xs text-zinc-400">
                    min/class{" "}
                    <input type="number" min={5} max={500} value={minPerClass} onChange={(e) => setMinPerClass(Math.max(5, Number(e.target.value) || 5))} className="w-16 rounded border border-zinc-700 bg-zinc-900 px-1" />
                  </label>
                </div>
                {status && status.readiness.total === 0 ? (
                  <p className="text-sm text-zinc-400">No captures yet. Pick a label, draw, and save. Nothing is pre-filled.</p>
                ) : (
                  <div className="space-y-1">
                    {Object.entries(counts).map(([l, n]) => (
                      <label key={l} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={trainLabels.includes(l)} onChange={(e) => setTrainLabels((p) => (e.target.checked ? [...p, l] : p.filter((x) => x !== l)))} />
                        <span className="w-16 text-lg">{l}</span>
                        <div className="h-2 flex-1 rounded bg-zinc-800">
                          <div className={`h-2 rounded ${n >= minPerClass ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${Math.min(100, (n / minPerClass) * 100)}%` }} />
                        </div>
                        <span className="w-16 text-right font-mono text-xs">{n}/{minPerClass}</span>
                      </label>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-xs text-zinc-500">Training uses checked labels (all labels with captures if none checked). It is refused while any chosen label is below the minimum ({status?.readiness.minimum ?? minPerClass}; hard floor 5).</p>
                <button onClick={requestTrain} className="mt-2 rounded bg-cyan-700 px-3 py-1 text-sm">Train on my captures…</button>
              </div>

              <div className="rounded border border-zinc-800 p-3">
                <h2 className="mb-2 text-sm font-semibold">Training jobs (approval required)</h2>
                {!status?.jobs.length && <p className="text-sm text-zinc-500">No jobs yet.</p>}
                <div className="space-y-2">
                  {[...(status?.jobs || [])].reverse().map((j) => (
                    <div key={j.id} className="rounded border border-zinc-800 p-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono">{j.id}</span>
                        <span className="rounded border border-zinc-600 px-1 uppercase">{j.status}</span>
                        <span className="text-zinc-500">{new Date(j.createdAt).toLocaleString()}</span>
                        {j.status === "awaiting_approval" && (
                          <>
                            <button onClick={() => approveAndRun(j)} className="rounded bg-emerald-700 px-2 py-0.5">Approve &amp; run (CPU)</button>
                            <button onClick={() => reject(j)} className="rounded border border-zinc-700 px-2 py-0.5">Reject</button>
                          </>
                        )}
                      </div>
                      <div className="mt-1 text-zinc-400">
                        {Object.entries(j.perClassCounts).map(([l, n]) => `${l}:${n}`).join("  ")} · dataset {j.datasetSha256.slice(0, 12)}…
                      </div>
                      {j.result?.final && (
                        <div className="mt-1 font-mono text-zinc-300">
                          test acc {j.result.final.test.accuracy} · val acc {j.result.final.val.accuracy} · chance {j.result.final.chance_accuracy} · run {j.runId}
                          {j.result.perClassTestAccuracy && <div>per-class test: {Object.entries(j.result.perClassTestAccuracy).map(([l, a]) => `${l} ${a}`).join("  ")}</div>}
                        </div>
                      )}
                      {j.error && <div className="mt-1 text-amber-400">{j.error}</div>}
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded border border-zinc-800 p-3">
                <h2 className="mb-2 text-sm font-semibold">Dataset ({status?.captures.length ?? 0})</h2>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                  {(status?.captures || []).map((c) => (
                    <div key={c.id} className={`rounded border p-1 text-center text-[10px] ${c.verified ? "border-zinc-800" : "border-red-600"}`}>
                      {c.thumb ? <img src={c.thumb} alt={c.label} width={64} height={64} className="mx-auto" /> : <div className="h-16 text-red-400">sha mismatch</div>}
                      <div>{c.label}</div>
                      <button onClick={() => del(c.id)} className="text-zinc-500 hover:text-red-400">delete</button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}
