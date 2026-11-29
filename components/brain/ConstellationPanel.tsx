"use client"

/**
 * Constellation + anti-drift + frequency-band panel for /brain.
 * Calls /api/brain/constellation (real deploy, real return-to-self). Hz values are
 * scheduler-band labels — not authentication, not measured. HOLD_VYRNA_UNSYNC.
 */
import { useCallback, useEffect, useState } from "react"
import { Network, RotateCcw, Play, ShieldCheck } from "lucide-react"
import { phaseForNodeStatus } from "@/lib/harmonic/echoPhases"

const EXAMPLE = JSON.stringify(
  {
    goal: "Harden SSH on my lab box",
    maxParallel: 2,
    scope: { allowedLanes: ["build", "defense"], maxRuntimeMs: 180000 },
    nodes: [
      { id: "plan", kind: "left.task", prompt: "triage SSH hardening", taskClass: "TRIAGE", band: 963 },
      { id: "cfg", prompt: "List 5 sshd_config hardening settings with one-line reasons.", deps: ["plan"], lane: "defense", mustInclude: ["PermitRootLogin"] },
      { id: "verify", prompt: "How do I verify sshd_config syntax before restarting?", deps: ["plan"], lane: "defense", band: 109 },
      { id: "wrap", kind: "left.task", prompt: "merge results", deps: ["cfg", "verify"], taskClass: "PATCH", band: 108 },
    ],
  },
  null,
  2,
)

type Report = {
  id: string
  status: string
  dispatchOrder: string[]
  nodes: Array<{ id: string; status: string; band: string; attempts: number; latencyMs: number; output: string | null; error: string | null; drift: Array<{ check: string; action: string }> }>
  returnToSelf: { ok: boolean; activeAfter: number; abortedWorkers: number; releasedTasks: number; lanesRebaselined: string[]; modelsUnloaded: string[]; resultsFile: string | null } | null
  errors: string[]
}

export function ConstellationPanel({ headers }: { headers: () => Record<string, string> }) {
  const [spec, setSpec] = useState(EXAMPLE)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<Report | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [state, setState] = useState<{ reports: Array<{ id: string; goal: string; status: string; returnToSelfOk: boolean | null }>; audit: Array<{ atMs: number; constellationId: string | null; nodeId: string | null; check: string; action: string; detail: string }>; swrrWindow: number[] } | null>(null)

  const load = useCallback(async () => {
    const r = await fetch("/api/brain/constellation", { cache: "no-store", headers: headers() })
    if (r.ok) setState(await r.json())
  }, [headers])
  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const post = async (body: unknown) => {
    setBusy(true)
    setErr(null)
    try {
      const r = await fetch("/api/brain/constellation", { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify(body) })
      const j = await r.json()
      if (j.report) setReport(j.report)
      if (!j.ok && j.error) setErr(j.error)
      if (j.report?.errors?.length) setErr(j.report.errors.join(", "))
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const deploy = () => {
    try {
      post({ action: "deploy", spec: JSON.parse(spec) })
    } catch {
      setErr("spec is not valid JSON")
    }
  }

  return (
    <section className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Network className="h-4 w-4 text-cyan-400" />
        <h3 className="text-xs uppercase tracking-wider text-zinc-300">Constellations · anti-drift · return to self</h3>
        <span className="ml-auto text-[10px] text-zinc-500">963/594/109/108 = priority-band labels (SWRR weights 8/5/3/2) — not auth</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <textarea value={spec} onChange={(e) => setSpec(e.target.value)} spellCheck={false} className="h-64 w-full rounded border border-zinc-800 bg-black/70 p-2 font-mono text-[11px] text-zinc-200" />
          <div className="flex gap-2">
            <button disabled={busy} onClick={deploy} className="flex items-center gap-1 rounded border border-cyan-500/40 px-2 py-1 text-xs text-cyan-200 disabled:opacity-50">
              <Play className="h-3 w-3" /> {busy ? "Deploying…" : "Deploy"}
            </button>
            <button disabled={busy} onClick={() => { try { post({ action: "validate", spec: JSON.parse(spec) }) } catch { setErr("spec is not valid JSON") } }} className="flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300">
              <ShieldCheck className="h-3 w-3" /> Validate
            </button>
            <button disabled={busy} onClick={() => post({ action: "return_to_self" })} className="flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300">
              <RotateCcw className="h-3 w-3" /> Return to self
            </button>
          </div>
          {err && <div className="text-xs text-red-400">{err}</div>}
          <div className="font-mono text-[10px] text-zinc-500">SWRR window: {state?.swrrWindow?.join(" ")}</div>
        </div>
        <div className="space-y-2 text-xs">
          {report ? (
            <>
              <div className="font-mono">
                {report.id} · <span className={report.status === "COMPLETE" ? "text-emerald-400" : "text-amber-400"}>{report.status}</span> · dispatch {report.dispatchOrder.join(" → ")}
              </div>
              {report.returnToSelf && (
                <div className={report.returnToSelf.ok ? "text-emerald-300" : "text-red-300"}>
                  return-to-self {report.returnToSelf.ok ? "OK" : "INCOMPLETE"} · active after {report.returnToSelf.activeAfter} · aborted {report.returnToSelf.abortedWorkers} · released {report.returnToSelf.releasedTasks} · lanes {report.returnToSelf.lanesRebaselined.join(",") || "—"} · unloaded {report.returnToSelf.modelsUnloaded.join(",") || "—"}
                </div>
              )}
              <div className="max-h-56 overflow-auto space-y-1">
                {report.nodes.map((n) => (
                  <div key={n.id} className="rounded border border-zinc-800 p-1.5">
                    <div className="font-mono">
                      {n.id} <span className="text-zinc-500">[{n.band}]</span> <span className="text-violet-300" title="Echo Sync phase (lifecycle label)">{phaseForNodeStatus(n.status, n.attempts)}</span> {n.status} · {n.attempts} att · {Math.round(n.latencyMs)} ms {n.error ? `· ${n.error}` : ""}
                      {n.drift.length > 0 && <span className="text-amber-400"> · drift {n.drift.map((d) => `${d.check}:${d.action}`).join(",")}</span>}
                    </div>
                    {n.output && <div className="mt-0.5 whitespace-pre-wrap text-zinc-400">{n.output.slice(0, 400)}</div>}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-zinc-500">No run yet this session.</div>
          )}
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Recent</div>
          <div className="max-h-24 overflow-auto font-mono text-[11px] text-zinc-400">
            {state?.reports?.map((r) => <div key={r.id}>{r.id} {r.status} rts={String(r.returnToSelfOk)} {r.goal.slice(0, 40)}</div>)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Anti-drift audit</div>
          <div className="max-h-24 overflow-auto font-mono text-[11px] text-zinc-400">
            {state?.audit?.slice().reverse().map((a, i) => <div key={i}>{a.constellationId ?? "-"}/{a.nodeId ?? "-"} {a.check} {a.action} {a.detail}</div>)}
          </div>
        </div>
      </div>
    </section>
  )
}
