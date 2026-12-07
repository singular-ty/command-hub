"use client"

/**
 * /ops/control-plane — Command Hub control plane (Kotlin coroutine brain + TS runtime).
 * This is NOT the Off-Sec lab C2 console (/offsec/c2). Real status from /api/brain, /api/brain/runtime,
 * /api/sigma-lane and /api/compute. No mock values.
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Activity, Brain, Cpu, Radio, RefreshCw } from "lucide-react"
import { HubModuleShell } from "@/components/layout/hub-module-shell"

type AnyRec = Record<string, unknown>

export default function ControlPlanePage() {
  const [token, setToken] = useState("")
  const [kotlin, setKotlin] = useState<AnyRec | null>(null)
  const [runtime, setRuntime] = useState<AnyRec | null>(null)
  const [sigma, setSigma] = useState<AnyRec | null>(null)
  const [jobs, setJobs] = useState<AnyRec | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [taskKind, setTaskKind] = useState("status")
  const [taskResult, setTaskResult] = useState<AnyRec | null>(null)

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const load = useCallback(async () => {
    setErr(null)
    const h = headers()
    const grab = async (url: string) => {
      const r = await fetch(url, { cache: "no-store", headers: h })
      const j = await r.json().catch(() => ({}))
      return { http: r.status, ...j }
    }
    try {
      const [k, rt, sg, jb] = await Promise.all([
        grab("/api/brain?action=status"),
        grab("/api/brain/runtime"),
        grab("/api/sigma-lane?action=status"),
        grab("/api/compute?action=jobs"),
      ])
      setKotlin(k)
      setRuntime(rt)
      setSigma(sg)
      setJobs(jb)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [headers])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])

  async function postRuntime(body: Record<string, unknown>) {
    setBusy(true)
    setTaskResult(null)
    try {
      const r = await fetch("/api/brain/runtime", { method: "POST", headers: headers(), body: JSON.stringify(body) })
      const j = await r.json()
      setTaskResult({ http: r.status, ...j })
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const kotlinOk = Boolean(kotlin?.ok)
  const sigmaKotlin =
    (typeof sigma?.kotlinRuntime === "string" && sigma.kotlinRuntime) ||
    (typeof (sigma?.hemisphereStatus as AnyRec | undefined)?.kotlinRuntime === "string" &&
      String((sigma?.hemisphereStatus as AnyRec).kotlinRuntime)) ||
    "—"
  const lanes = Array.isArray(runtime?.lanes) ? (runtime!.lanes as AnyRec[]) : Array.isArray(sigma?.lanes) ? (sigma!.lanes as AnyRec[]) : []
  const metrics = (runtime?.metrics as AnyRec) || {}
  const jobList = Array.isArray(jobs?.jobs) ? (jobs!.jobs as AnyRec[]) : []
  const jobStats = (jobs?.stats as AnyRec) || {}
  const pulse = (runtime?.pulse as AnyRec) || {}

  return (
    <HubModuleShell
      title="Control Plane"
      subtitle="Command Hub control plane — Kotlin coroutine brain and the in-process TS runtime. Not the Off-Sec lab C2 console."
      actions={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" onClick={() => void load()} className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
          </button>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Hub API token"
            autoComplete="off"
            className="w-40 rounded-none border border-white/30 bg-black px-2 py-1 text-xs text-white"
            title="HUB_API_TOKEN — kept in memory for this tab only"
          />
        </div>
      }
    >
      <div className="space-y-4 font-mono text-sm">
        <div className="flex flex-wrap gap-3 text-[11px] uppercase tracking-widest text-white/70">
          <Link href="/ai/brain" className="border border-white/30 px-2 py-1 text-white hover:border-white">
            <Brain className="mr-1 inline h-3.5 w-3.5" /> Brain Hemisphere
          </Link>
          <Link href="/ops/compute?tab=pool" className="border border-white/30 px-2 py-1 text-white hover:border-white">
            <Cpu className="mr-1 inline h-3.5 w-3.5" /> Compute pool
          </Link>
          <Link href="/offsec/c2" className="border border-white/20 px-2 py-1 text-white/60 hover:border-white hover:text-white">
            <Radio className="mr-1 inline h-3.5 w-3.5" /> Lab C2 console (separate)
          </Link>
        </div>

        {err ? <div className="border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">{err}</div> : null}

        <section className="grid gap-3 md:grid-cols-3">
          <div className="border border-white/20 p-3 space-y-1">
            <div className="text-[11px] uppercase tracking-widest text-white/50">Kotlin engine (/api/brain)</div>
            <div className="text-lg">{kotlinOk ? <span className="text-emerald-300">jar attached</span> : <span className="text-white/50">not attached</span>}</div>
            <div className="text-[11px] text-white/50 break-words">{String(kotlin?.error || kotlin?.hint || kotlin?.bridge || "status from the brain-hemisphere jar bridge")}</div>
          </div>
          <div className="border border-white/20 p-3 space-y-1">
            <div className="text-[11px] uppercase tracking-widest text-white/50">Sigma-lane runtime</div>
            <div className="text-lg text-white">{sigmaKotlin || (sigma?.ok ? "reachable" : "unreachable")}</div>
            <div className="text-[11px] text-white/50">kotlinRuntime reported by /api/sigma-lane. hook_only means the jar is missing; attached means the coroutine engine is on disk.</div>
          </div>
          <div className="border border-white/20 p-3 space-y-1">
            <div className="text-[11px] uppercase tracking-widest text-white/50">TS runtime (/api/brain/runtime)</div>
            <div className="text-lg">{runtime?.ok ? <span className="text-emerald-300">in-process</span> : <span className="text-white/50">unreachable</span>}</div>
            <div className="text-[11px] text-white/50">
              asks {String(metrics.asks ?? "—")} · symbolic hits {String(metrics.symbolicHits ?? "—")} · fallbacks {String(metrics.fallbacks ?? "—")}
            </div>
          </div>
        </section>

        <section className="border border-white/20 p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-widest text-white/50">Lanes / pulse (real snapshot)</div>
          <div className="text-[11px] text-white/60">
            pulse tick {String(pulse.tick ?? "—")} · phase {String(pulse.phase ?? "—")} · constructive {pulse.constructive == null ? "—" : String(pulse.constructive)}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {lanes.length === 0 ? <div className="text-white/40 text-xs">No lanes in the last snapshot (token may be required).</div> : null}
            {lanes.map((ln, i) => (
              <div key={String(ln.id ?? i)} className="border border-white/15 px-2 py-1 text-xs">
                <div className="text-white">{String(ln.id ?? ln.name ?? `lane-${i}`)}</div>
                <div className="text-white/50">{String(ln.mode ?? ln.band ?? "")} {ln.hz != null ? `${ln.hz} Hz` : ""}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="border border-white/20 p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-widest text-white/50">Post a control-plane task (TS runtime, real handler)</div>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void postRuntime({ action: taskKind })
            }}
          >
            <select value={taskKind} onChange={(e) => setTaskKind(e.target.value)} className="border border-white/30 bg-black px-2 py-1 text-xs">
              <option value="status">status</option>
              <option value="pulse">pulse</option>
              <option value="lanes">lanes</option>
              <option value="smoke">smoke</option>
            </select>
            <button type="submit" className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
              <Activity className="h-3.5 w-3.5" /> Run
            </button>
          </form>
          {taskResult ? (
            <pre className="max-h-48 overflow-auto border border-white/10 bg-black/60 p-2 text-[11px] text-white/80">
              {JSON.stringify(taskResult, null, 2)}
            </pre>
          ) : null}
        </section>

        <section className="border border-white/20 p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-widest text-white/50">Compute job queue (/api/compute?action=jobs)</div>
          <div className="text-[11px] text-white/60">
            stats: {Object.keys(jobStats).length ? JSON.stringify(jobStats) : "—"}
          </div>
          <ul className="space-y-1 text-xs">
            {jobList.length === 0 ? <li className="text-white/40">No jobs listed.</li> : null}
            {jobList.slice(0, 20).map((j, i) => (
              <li key={String(j.id ?? i)} className="border border-white/10 px-2 py-1">
                <span className="text-white">{String(j.id ?? "job")}</span>{" "}
                <span className="text-white/50">{String(j.status ?? j.state ?? "")} {String(j.kind ?? j.type ?? "")}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </HubModuleShell>
  )
}
