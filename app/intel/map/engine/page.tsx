"use client"

/**
 * /intelligence/kepler/engine — Kepler Intelligence Engine.
 * Ingest CSV/GeoJSON/JSON → validated → rules extraction (+ optional local Ollama, labeled INFERRED)
 * → normalized entity graph → rendered with the existing KeplerModule → handed to AXIOS/Heimdall as a job.
 * Graphs are cached in IndexedDB (CommandHubKeplerEngine) and stored server-side.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { AlertTriangle, Database, Send, Upload } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import type { Entity, EntityGraph, EntityType } from "@/lib/kepler-engine/types"
import { cacheGraph, getMapState, openKeplerCache, readCachedGraph, setMapState } from "@/lib/kepler-engine/idb-cache"

const KeplerModule = dynamic(() => import("@/components/maps/kepler-module"), { ssr: false })

const EVIDENCE_STYLE: Record<string, string> = {
  OBSERVED: "border-emerald-500/50 text-emerald-300",
  DOCUMENTED: "border-sky-500/50 text-sky-300",
  CORRELATED: "border-violet-500/50 text-violet-300",
  INFERRED: "border-amber-500/50 text-amber-300 border-dashed",
  HYPOTHESIS: "border-zinc-500/50 text-zinc-400 border-dotted",
}

interface Payload {
  ok: boolean
  error?: string
  graph: EntityGraph
  kepler: any[]
  heimdall: { aliasGroups: any[]; repeatedLocations: any[]; temporalOverlap: any[]; candidates: any[] }
}

export default function KeplerEnginePage() {
  const [token, setToken] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [operation, setOperation] = useState("")
  const [useLlm, setUseLlm] = useState(false)
  const [data, setData] = useState<Payload | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<EntityType | "all">("all")
  const [selected, setSelected] = useState<Entity | null>(null)
  const [job, setJob] = useState<any | null>(null)
  const [cacheNote, setCacheNote] = useState<string | null>(null)

  const headers = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  const accept = useCallback(async (d: Payload) => {
    setData(d)
    setSelected(null)
    try {
      const db = await openKeplerCache()
      await cacheGraph(db, d.graph)
      await setMapState(db, "lastGraphId", d.graph.graphId)
      setCacheNote(`cached ${d.graph.graphId} in IndexedDB`)
    } catch (e) {
      setCacheNote(`IndexedDB cache unavailable: ${e instanceof Error ? e.message : String(e)}`)
    }
  }, [])

  useEffect(() => {
    // Show the last graph from the browser cache, if any (no network needed).
    void (async () => {
      try {
        const db = await openKeplerCache()
        const last = await getMapState<string>(db, "lastGraphId")
        const g = last ? await readCachedGraph(db, last) : null
        if (g) setCacheNote(`last cached graph: ${g.graphId} (${g.entities.length} entities) — build or load to render`)
      } catch {}
    })()
  }, [])

  const call = async (fn: () => Promise<Response>) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      const d = await r.json()
      if (!r.ok || !d.ok) throw new Error(d.error || (d.graph?.validation?.errors || []).join("; ") || `http ${r.status}`)
      return d
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return null
    } finally {
      setBusy(false)
    }
  }

  const build = async () => {
    const fd = new FormData()
    files.forEach((f) => fd.append("files", f))
    if (operation.trim()) fd.append("operation", operation.trim())
    if (useLlm) fd.append("llm", "1")
    const d = await call(() => fetch("/api/kepler-engine", { method: "POST", body: fd, headers: headers() }))
    if (d) await accept(d)
  }

  const loadTumbleweed = async () => {
    const d = await call(() => fetch("/api/kepler-engine?action=tumbleweed", { headers: headers() }))
    if (d) await accept(d)
  }

  const handoff = async (target: "AXIOS" | "Heimdall") => {
    if (!data) return
    const d = await call(() =>
      fetch("/api/kepler-engine", { method: "POST", headers: { "Content-Type": "application/json", ...headers() }, body: JSON.stringify({ action: "handoff", graphId: data.graph.graphId, target }) }),
    )
    if (!d) return
    setJob(d.job)
    const r = await call(() => fetch("/api/kepler-engine", { method: "POST", headers: { "Content-Type": "application/json", ...headers() }, body: JSON.stringify({ action: "run_job", jobId: d.job.id }) }))
    if (r) setJob(r.job)
  }

  const entities = useMemo(() => (data?.graph.entities ?? []).filter((e) => typeFilter === "all" || e.type === typeFilter), [data, typeFilter])
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const e of data?.graph.entities ?? []) c[e.type] = (c[e.type] ?? 0) + 1
    return c
  }, [data])

  return (
    <div className="flex min-h-screen bg-[#05070d] text-zinc-200">
      <Sidebar />
      <div className="flex-1">
        <Header title="Kepler Intelligence Engine" />
        <main className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3 rounded border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs">
            <input type="file" multiple accept=".csv,.json,.geojson" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            <input value={operation} onChange={(e) => setOperation(e.target.value)} placeholder="operation (optional)" className="rounded border border-zinc-700 bg-black px-2 py-1" />
            <label className="flex items-center gap-1"><input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} /> local model extraction (INFERRED)</label>
            <button disabled={!files.length || busy} onClick={build} className="flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-500/10 px-2 py-1 text-cyan-200 disabled:opacity-40"><Upload className="h-3.5 w-3.5" /> Build graph</button>
            <button disabled={busy} onClick={loadTumbleweed} className="flex items-center gap-1 rounded border border-zinc-600 px-2 py-1"><Database className="h-3.5 w-3.5" /> Load Operation Tumbleweed</button>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Hub API token" className="ml-auto w-40 rounded border border-zinc-700 bg-black px-2 py-1" />
          </div>
          {error && <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200"><AlertTriangle className="h-4 w-4" /> {error}</div>}
          {cacheNote && <div className="font-mono text-[11px] text-zinc-500">{cacheNote}</div>}
          {data && (
            <>
              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                <button onClick={() => setTypeFilter("all")} className={`rounded border px-2 py-0.5 ${typeFilter === "all" ? "border-cyan-400" : "border-zinc-700"}`}>all {data.graph.entities.length}</button>
                {Object.entries(counts).map(([t, n]) => (
                  <button key={t} onClick={() => setTypeFilter(t as EntityType)} className={`rounded border px-2 py-0.5 ${typeFilter === t ? "border-cyan-400" : "border-zinc-700"}`}>{t} {n}</button>
                ))}
                <span className="text-zinc-500">· {data.graph.relationships.length} relationships · extraction: rules{data.graph.extraction.llm.attempted ? ` + ${data.graph.extraction.llm.model ?? "model"} (${data.graph.extraction.llm.state})` : ""}</span>
                {data.graph.validation.warnings.length > 0 && <span className="text-amber-400">· {data.graph.validation.warnings.length} validation warnings</span>}
              </div>
              <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
                <div style={{ height: 480 }}>
                  <KeplerModule datasets={data.kepler} height="100%" />
                </div>
                <section className="space-y-2 rounded border border-zinc-800 p-3 text-xs">
                  <div className="flex gap-2">
                    <button disabled={busy} onClick={() => handoff("AXIOS")} className="flex items-center gap-1 rounded border border-zinc-600 px-2 py-1"><Send className="h-3 w-3" /> Hand to AXIOS</button>
                    <button disabled={busy} onClick={() => handoff("Heimdall")} className="flex items-center gap-1 rounded border border-zinc-600 px-2 py-1"><Send className="h-3 w-3" /> Hand to Heimdall</button>
                  </div>
                  {job && <div className="rounded border border-zinc-800 p-2 font-mono text-[10px]">job {job.id} · {job.status}{job.error ? ` · ${job.error}` : ""}{job.resultPreview ? <div className="mt-1 whitespace-pre-wrap text-amber-200/80">{String(job.resultPreview).slice(0, 1200)}</div> : null}</div>}
                  {selected ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2"><span className={`rounded border px-1.5 font-mono text-[10px] ${EVIDENCE_STYLE[selected.evidenceClass]}`}>{selected.evidenceClass}</span><b>{selected.name}</b> <span className="text-zinc-500">{selected.type}</span></div>
                      {selected.aliases.length > 0 && <div className="text-zinc-500">aliases: {selected.aliases.join(", ")}</div>}
                      {selected.attributes.claim_status && <div>claim status: {selected.attributes.claim_status}</div>}
                      {selected.attributes.mention_count && <div className="text-zinc-500">corpus: {selected.attributes.mention_count} mentions · {selected.attributes.source_count} sources ({selected.attributes.source_kinds}) · {selected.attributes.first_cited} → {selected.attributes.last_cited}</div>}
                      <div>geo: {selected.geo ? `${selected.geo.lat}, ${selected.geo.lon} · ${selected.geo.method}${selected.attributes.geo_method ? ` (${selected.attributes.geo_method})` : ""} · ${selected.geo.evidenceClass}` : "not placed"}</div>
                      <div className="text-zinc-500">mentions ({selected.mentions.length}):</div>
                      <ul className="max-h-60 space-y-1 overflow-auto">
                        {selected.mentions.slice(0, 40).map((m, i) => (
                          <li key={i} className="rounded bg-black/50 p-1 text-[10px]"><span className="text-zinc-500">{m.method} · {m.evidenceClass} · record {m.recordId}</span>{m.citation?.title ? <div>{m.citation.title}{m.citation.date ? ` (${m.citation.date})` : ""}</div> : null}<div className="text-zinc-400">“{m.surface}”{m.field ? ` · field ${m.field}` : ""}</div></li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="text-zinc-500">Select an entity for its provenance.</div>
                  )}
                </section>
              </div>
              <section className="max-h-72 overflow-auto rounded border border-zinc-800 p-2 font-mono text-[11px]">
                {entities.slice(0, 400).map((e) => (
                  <button key={e.id} onClick={() => setSelected(e)} className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-zinc-900">
                    <span className={`rounded border px-1 text-[9px] ${EVIDENCE_STYLE[e.evidenceClass]}`}>{e.evidenceClass}</span>
                    <span className="w-20 text-zinc-500">{e.type}</span>
                    <span>{e.name}</span>
                    <span className="ml-auto text-zinc-600">{e.attributes.mention_count ? `${e.attributes.mention_count} mentions in ${e.attributes.source_count ?? "?"} sources (corpus)` : `${e.mentions.length} mentions`}{e.geo ? " · placed" : ""}</span>
                  </button>
                ))}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
