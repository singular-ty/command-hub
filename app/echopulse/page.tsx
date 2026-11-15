"use client"

/**
 * /echopulse — Operation EchoPulse signal-analysis console.
 * Layout per the EchoPulse brief: sources (left) · Kepler map of located observations (center)
 * · observation detail with evidence + provenance (right) · event timeline (bottom).
 * Everything shown comes from /api/echopulse: computed features of an uploaded artifact.
 * Nothing animates unless a real event arrived. Live SDR capture is not available here
 * (needs SoapySDR hardware) and is shown as such.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { Activity, AlertTriangle, FileAudio, Network, Radio, ScrollText, Table, Upload } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import type { EchoPulseEvent } from "@/lib/echopulse/types"

const KeplerModule = dynamic(() => import("@/components/maps/kepler-module"), { ssr: false })

const SOURCES = [
  { id: "network", label: "Network (pcap / pcapng)", icon: Network, live: false },
  { id: "rf", label: "RF (SigMF / raw IQ files)", icon: Radio, live: false },
  { id: "audio", label: "Audio (WAV)", icon: FileAudio, live: false },
  { id: "log", label: "Logs", icon: ScrollText, live: false },
  { id: "telemetry", label: "Telemetry (CSV / JSON)", icon: Table, live: false },
]

const EVIDENCE_STYLE: Record<string, string> = {
  OBSERVED: "border-emerald-500/50 text-emerald-300",
  DOCUMENTED: "border-sky-500/50 text-sky-300",
  CORRELATED: "border-violet-500/50 text-violet-300",
  INFERRED: "border-amber-500/50 text-amber-300 border-dashed",
  HYPOTHESIS: "border-zinc-500/50 text-zinc-400 border-dotted",
}

export default function EchoPulsePage() {
  const [token, setToken] = useState("")
  const [events, setEvents] = useState<EchoPulseEvent[]>([])
  const [selected, setSelected] = useState<EchoPulseEvent | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [meta, setMeta] = useState<File | null>(null)
  const [metricColumns, setMetricColumns] = useState("")
  const [source, setSource] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pulseId, setPulseId] = useState<string | null>(null)
  const [kepler, setKepler] = useState<any | null>(null)

  const headers = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  // Only the newest load may update state (a slow unauthenticated first load must not overwrite a later one).
  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setError(null)
    try {
      const r = await fetch("/api/echopulse?action=events", { headers: headers(), cache: "no-store" })
      const d = await r.json()
      if (seq !== loadSeq.current) return
      if (!r.ok || !d.ok) throw new Error(d.error || `http ${r.status}`)
      setEvents(d.events)
      const k = await fetch("/api/echopulse?action=kepler", { headers: headers(), cache: "no-store" }).then((x) => x.json())
      if (seq !== loadSeq.current) return
      if (k.ok) setKepler(k.dataset)
    } catch (e) {
      if (seq === loadSeq.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [headers])

  useEffect(() => {
    void load()
  }, [load])

  const analyze = async () => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append("file", file)
      if (meta) fd.append("sigmfMeta", meta)
      if (metricColumns.trim()) fd.append("metricColumns", metricColumns.trim())
      if (source.trim()) fd.append("source", source.trim())
      const r = await fetch("/api/echopulse", { method: "POST", body: fd, headers: headers() })
      const d = await r.json()
      if (!r.ok || !d.ok) throw new Error(d.error || `http ${r.status}`)
      const first = d.result.events[0] as EchoPulseEvent
      setSelected(first)
      setPulseId(first.eventId) // single pulse: one real new event
      setTimeout(() => setPulseId(null), 900)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const timeline = useMemo(() => [...events].sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1)).slice(0, 120), [events])

  return (
    <div className="flex min-h-screen bg-[#05070d] text-zinc-200">
      <Sidebar />
      <div className="flex-1">
        <Header title="EchoPulse — Signal Analysis" />
        <main className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-zinc-800 bg-zinc-950/60 px-3 py-2 font-mono text-xs">
            <span className="uppercase tracking-[0.2em] text-zinc-500">Operation EchoPulse · digital signal analysis · node tracking</span>
            <label className="flex items-center gap-2">
              <span className="text-zinc-500">hub token</span>
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} className="w-48 rounded border border-zinc-700 bg-black px-2 py-1" placeholder="Hub API token" />
            </label>
          </div>
          {error && (
            <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              <AlertTriangle className="h-4 w-4" /> {error}
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-[260px_1fr_320px]">
            <section className="space-y-3 rounded border border-zinc-800 p-3">
              <h2 className="font-mono text-xs uppercase tracking-widest text-zinc-500">Sources</h2>
              {SOURCES.map((s) => (
                <div key={s.id} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2"><s.icon className="h-4 w-4 text-cyan-400" />{s.label}</span>
                  <span className="text-[10px] text-zinc-500">{events.filter((e) => e.signal.domain === s.id).length}</span>
                </div>
              ))}
              <div className="rounded border border-dashed border-zinc-700 p-2 text-[11px] text-zinc-500">Live SDR capture: not available — needs a SoapySDR-compatible radio attached to this node (untested).</div>
              <div className="space-y-2 border-t border-zinc-800 pt-3 text-xs">
                <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full" />
                <label className="block text-zinc-500">SigMF meta (for .sigmf-data)<input type="file" accept=".sigmf-meta,application/json" onChange={(e) => setMeta(e.target.files?.[0] ?? null)} className="mt-1 w-full" /></label>
                <input value={metricColumns} onChange={(e) => setMetricColumns(e.target.value)} placeholder="telemetry anomaly columns (a,b)" className="w-full rounded border border-zinc-700 bg-black px-2 py-1" />
                <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="source URL / path (provenance)" className="w-full rounded border border-zinc-700 bg-black px-2 py-1" />
                <button onClick={analyze} disabled={!file || busy} className="flex w-full items-center justify-center gap-2 rounded border border-cyan-500/50 bg-cyan-500/10 px-2 py-1.5 text-cyan-200 disabled:opacity-40">
                  <Upload className="h-3.5 w-3.5" /> {busy ? "Analyzing…" : "Ingest + analyze"}
                </button>
              </div>
            </section>
            <section className="min-h-[420px] rounded border border-zinc-800">
              {kepler && kepler.data.rows.length ? (
                <div style={{ height: 420 }}>
                  <KeplerModule datasets={[kepler]} height="100%" />
                </div>
              ) : (
                <div className="flex h-[420px] items-center justify-center p-6 text-center text-sm text-zinc-500">
                  No located observations yet. Only artifacts that carry their own coordinates (data columns, SigMF geolocation) are placed on the map.
                </div>
              )}
            </section>
            <section className="space-y-2 rounded border border-zinc-800 p-3 text-xs">
              <h2 className="font-mono uppercase tracking-widest text-zinc-500">Observation</h2>
              {selected ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${EVIDENCE_STYLE[selected.evidence]}`}>{selected.evidence}</span>
                    <span className="font-mono text-zinc-400">{selected.type}</span>
                  </div>
                  <div>time: {selected.timestamp} <span className="text-zinc-500">({String((selected.features as any).timestampOrigin ?? "artifact")})</span></div>
                  <div>domain: {selected.signal.domain} · protocol: {selected.signal.protocol ?? "unknown"} · channel: {selected.signal.channel ?? "unknown"}</div>
                  <div>frequency: {selected.signal.frequencyHz != null ? `${selected.signal.frequencyHz} Hz` : "unknown"}</div>
                  <div>location: {selected.location ? `${selected.location.lat}, ${selected.location.lon} (${selected.location.origin})` : "unknown"}</div>
                  <div>label: {selected.classification.label} {selected.classification.method ? `(${selected.classification.method})` : ""} · confidence: {selected.classification.confidence ?? "not computed"}</div>
                  <div className="break-all text-zinc-500">sha256 {selected.provenance.sha256}</div>
                  <div className="text-zinc-500">{selected.provenance.filename} · {selected.provenance.source ?? "source unknown"} · {selected.provenance.parserVersion}</div>
                  <pre className="max-h-64 overflow-auto rounded bg-black/60 p-2 text-[10px] text-zinc-400">{JSON.stringify(selected.features, null, 1).slice(0, 6000)}</pre>
                </div>
              ) : (
                <div className="text-zinc-500">Select an event from the timeline.</div>
              )}
            </section>
          </div>
          <section className="rounded border border-zinc-800 p-3">
            <h2 className="mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-zinc-500"><Activity className="h-3.5 w-3.5" /> Timeline · {events.length} events on WhisperMesh</h2>
            <div className="max-h-56 space-y-1 overflow-auto font-mono text-[11px]">
              {timeline.map((e) => (
                <button key={e.eventId} onClick={() => setSelected(e)} className={`flex w-full items-center gap-3 rounded px-2 py-1 text-left hover:bg-zinc-900 ${pulseId === e.eventId ? "animate-pulse bg-cyan-500/10" : ""}`}>
                  <span className="w-48 shrink-0 text-zinc-500">{e.timestamp}</span>
                  <span className={`rounded border px-1 text-[9px] ${EVIDENCE_STYLE[e.evidence]}`}>{e.evidence}</span>
                  <span className={e.type.endsWith("anomaly.observed") ? "text-amber-300" : "text-zinc-300"}>{e.type.replace("echopulse.", "")}</span>
                  <span className="text-zinc-500">{e.signal.domain}</span>
                  <span className="truncate text-zinc-600">{e.provenance.filename}</span>
                </button>
              ))}
              {!timeline.length && <div className="text-zinc-600">No events yet.</div>}
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}
