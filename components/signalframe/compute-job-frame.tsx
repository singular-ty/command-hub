"use client"

/**
 * SignalFrame compute/job Frame — live measured panel.
 * Shows route, model, node, transport, and provenance from /api/sigpod.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Activity, AlertTriangle, RefreshCw } from "lucide-react"
import type { FabricSnapshot } from "@/lib/compute-fabric/types"
import type { ComputeEvent } from "@/lib/signalframe/compute-events"
import { computeJobFrameView, type ComputeJobFrameView } from "@/lib/signalframe/compute-job-frame"

const fmtTime = (ms: number | null | undefined) => (ms == null ? "—" : new Date(ms).toLocaleString())

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-[color:var(--ghost-line)] py-1.5 text-sm">
      <dt className="shrink-0 text-[10px] uppercase tracking-wider text-zinc-500">{label}</dt>
      <dd className="font-mono text-xs text-zinc-200 break-all text-right">{value ?? "—"}</dd>
    </div>
  )
}

export function ComputeJobFrame({ jobId, routeRequestId }: { jobId?: string; routeRequestId?: string }) {
  const [view, setView] = useState<ComputeJobFrameView>(() => computeJobFrameView(null))
  const [events, setEvents] = useState<ComputeEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const [snapRes, evRes] = await Promise.all([
        fetch("/api/sigpod", { cache: "no-store" }),
        fetch("/api/signalframe/compute-events?limit=12", { cache: "no-store" }),
      ])
      const snap = (await snapRes.json()) as FabricSnapshot & { error?: string }
      if (!snapRes.ok || snap.ok === false) throw new Error(snap.error || `http ${snapRes.status}`)
      setView(computeJobFrameView(snap, { jobId, routeRequestId }))
      if (evRes.ok) {
        const evJson = (await evRes.json()) as { events?: ComputeEvent[] }
        setEvents(Array.isArray(evJson.events) ? evJson.events.slice().reverse() : [])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setView(computeJobFrameView(null))
    } finally {
      setBusy(false)
    }
  }, [jobId, routeRequestId])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-zinc-500">
            <Activity className="h-3.5 w-3.5" /> SignalFrame · Compute / Job
          </div>
          <h2 className="mt-1 text-lg font-semibold text-zinc-100">Measured route and provenance</h2>
          <p className="mt-1 max-w-2xl text-xs text-zinc-500">{view.note}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
          </button>
          <Link href="/ops/compute?tab=sigpod" className="ghost-btn inline-flex items-center gap-1.5">
            /sigpod
          </Link>
        </div>
      </div>

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      )}

      <dl className="mt-4">
        <Row label="Job" value={view.job.id ? `${view.job.id} · ${view.job.status} · ${view.job.type}` : "—"} />
        <Row label="Route" value={view.route.requestId ? `${view.route.requestId} · ${view.route.outcome}` : "—"} />
        <Row label="Privacy" value={view.route.privacy ?? "—"} />
        <Row label="Allowed remote" value={view.route.allowedRemote == null ? "—" : String(view.route.allowedRemote)} />
        <Row label="Reason" value={view.route.reason ?? "—"} />
        <Row label="Model" value={view.model ?? "—"} />
        <Row
          label="Node"
          value={
            view.node.id
              ? `${view.node.id}${view.node.label ? ` (${view.node.label})` : ""}${view.node.reachability ? ` · ${view.node.reachability}` : ""}`
              : "—"
          }
        />
        <Row label="Transport" value={view.transport ?? "—"} />
        <Row label="Provenance node" value={view.provenance.sourceNodeId ?? "—"} />
        <Row label="Provenance model" value={view.provenance.model ?? "—"} />
        <Row label="Provenance route" value={view.provenance.routeRequestId ?? "—"} />
        <Row label="Decided at" value={fmtTime(view.provenance.decidedAt)} />
        <Row label="Artifact" value={view.provenance.artifactId ?? "—"} />
        <Row label="sha256" value={view.provenance.sha256 ?? "—"} />
        <Row
          label="RunPod"
          value={view.runpod ? `${view.runpod.status}${view.runpod.configured ? " (configured)" : ""}` : "—"}
        />
        <Row label="Snapshot" value={fmtTime(view.generatedAt)} />
      </dl>

      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wider text-zinc-400">Recent compute events</h3>
      {events.length === 0 ? (
        <p className="mt-2 text-xs text-zinc-500">No compute events on the WhisperMesh system bus yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {events.map((ev) => (
            <li key={ev.id} className="border-t border-[color:var(--ghost-line)] pt-1.5 font-mono text-[11px] text-zinc-300">
              <span className="uppercase text-zinc-500">{ev.kind}</span>
              {" · "}
              {ev.summary}
              {ev.sha256 ? ` · sha256=${ev.sha256}` : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
