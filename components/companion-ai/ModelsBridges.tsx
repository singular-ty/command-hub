"use client"

/** Ops → models / bridges. Real data: GET /api/companion/ai?models=1 and ?bridges=1. */
import { useCallback, useEffect, useState } from "react"
import { Copy, RefreshCw } from "lucide-react"

type Row = { tag: string | null; label: string; roles: string[]; capabilities: string[]; capsVerified: boolean; sizeGB: number | null; abliterated: boolean; fitsVram: boolean | string | null; runtime: string; sources: string[]; installed: boolean; pull: string | null; thinking: boolean | null; control: string | null; note: string | null }
type Models = { ok: boolean; probe: { source: string; up: boolean; installed: number; error: string | null }; numCtx: number; think: boolean; rows: Row[]; hermes: { reachable: boolean; url: string; models: string[]; tools: string; error: string | null; note: string } }
type Bridge = { bridge: string; description: string; actions: Record<string, string>; tools: string[]; status: string; missing: string | null }

const copy = (t: string) => void navigator.clipboard?.writeText(t)

export function ModelsBridges({ view, token }: { view: "models" | "bridges"; token: string }) {
  const [m, setM] = useState<Models | null>(null)
  const [b, setB] = useState<{ ok: boolean; rows: Bridge[]; error?: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await fetch(`/api/companion/ai?${view}=1`, { headers: token ? { authorization: `Bearer ${token}` } : {}, cache: "no-store" })
      const d = await r.json()
      if (!r.ok || d.ok === false) throw new Error(d.error || `HTTP ${r.status}`)
      if (view === "models") setM(d)
      else setB(d)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [view, token])
  useEffect(() => void load(), [load])

  const box = "space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs"
  const head = (
    <div className="flex items-center justify-between">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500">{view === "models" ? "model registry" : "MCP / GhostRelay bridges"}</span>
      <button type="button" className="cai-btn" onClick={() => void load()} disabled={busy}><RefreshCw size={11} /> {busy ? "…" : "refresh"}</button>
    </div>
  )
  if (err) return <div className={box}>{head}<div className="text-red-400">{err}</div></div>
  if (view === "bridges") {
    return (
      <div className={box} data-testid="bridges">
        {head}
        <p className="text-zinc-500">The EchoNexus policy (config/echonexus/MCP_POLICY.yaml) gates every listed companion tool on top of its grant. Default deny, audit hash-chained.</p>
        {b?.error ? <div className="text-red-400">{b.error}</div> : null}
        {(b?.rows ?? []).map((r) => (
          <div key={r.bridge} className="rounded border border-zinc-800 p-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-zinc-200">{r.bridge}</span>
              <span className={`cai-chip ${r.status === "RUNNABLE" ? "on" : r.status === "PARTIAL" ? "ask" : "planned"}`}>{r.status}</span>
            </div>
            <div className="text-zinc-500">{r.description}</div>
            <div className="mt-1 flex flex-wrap gap-1">{Object.entries(r.actions).map(([a, v]) => <span key={a} className={`cai-chip ${v === "permitted" ? "on" : v === "approval_required" ? "ask" : "planned"}`}>{a}:{v}</span>)}</div>
            <div className="mt-1 font-mono text-[10.5px] text-zinc-400">tools: {r.tools.join(", ") || "—"}</div>
            {r.missing ? <div className="text-amber-300/80">missing: {r.missing}</div> : null}
          </div>
        ))}
      </div>
    )
  }
  const installed = (m?.rows ?? []).filter((r) => r.installed)
  const notPulled = (m?.rows ?? []).filter((r) => !r.installed)
  const allPull = notPulled.filter((r) => r.pull && r.abliterated).map((r) => r.pull).join("\n")
  const caps = (r: Row) => (
    <span className="flex flex-wrap gap-1">
      {r.abliterated ? <span className="cai-chip on">abliterated</span> : null}
      {r.capabilities.map((c) => <span key={c} className="cai-chip">{c}</span>)}
      {!r.capsVerified ? <span className="cai-chip planned">caps unverified</span> : null}
      {r.thinking === null && r.runtime === "ollama" ? <span className="cai-chip planned">think: omitted</span> : null}
    </span>
  )
  return (
    <div className={box} data-testid="models">
      {head}
      {m ? (
        <div className="text-zinc-500">
          installed list from <span className="font-mono text-zinc-300">{m.probe.source}</span> · {m.probe.up ? `${m.probe.installed} installed` : `offline (${m.probe.error})`} · num_ctx {m.numCtx} · think sent only to thinking-capable models (value {String(m.think)})
        </div>
      ) : null}
      {m ? (
        <div className="rounded border border-zinc-800 p-2">
          <div className="flex items-center gap-2"><span className="text-zinc-200">Hermes Agent (Nous Research)</span><span className={`cai-chip ${m.hermes.reachable ? "on" : "planned"}`}>{m.hermes.reachable ? "reachable" : "not reachable"}</span><span className="cai-chip ask">tools: {m.hermes.tools}</span></div>
          <div className="font-mono text-[10.5px] text-zinc-400">{m.hermes.url}{m.hermes.error ? ` — ${m.hermes.error}` : ""}{m.hermes.models.length ? ` — ${m.hermes.models.join(", ")}` : ""}</div>
          <div className="text-zinc-500">{m.hermes.note}</div>
        </div>
      ) : null}
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">installed ({installed.length})</div>
      {installed.map((r) => (
        <div key={`${r.tag}-${r.label}`} className="rounded border border-zinc-800 p-2">
          <div className="font-mono text-zinc-200">{r.tag}</div>
          <div className="text-zinc-500">{r.label} · {r.sources.join("+")}</div>
          {caps(r)}
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <span className="text-[10px] uppercase tracking-wider text-zinc-500">not pulled ({notPulled.length})</span>
        {allPull ? <button type="button" className="cai-btn" onClick={() => copy(allPull)}><Copy size={11} /> copy abliterated pulls</button> : null}
      </div>
      {notPulled.map((r) => (
        <div key={`${r.tag}-${r.label}`} className="rounded border border-dashed border-zinc-800 p-2">
          <div className="text-zinc-300">{r.label}{r.sizeGB ? ` · ${r.sizeGB} GB` : ""}{r.fitsVram === false ? " · CPU offload" : ""}</div>
          {r.pull ? (
            <button type="button" className="mt-1 flex w-full items-center justify-between rounded bg-zinc-950 px-2 py-1 text-left font-mono text-[10.5px] text-emerald-300" onClick={() => copy(r.pull!)} title="copy">
              {r.pull} <Copy size={10} />
            </button>
          ) : (
            <div className="text-amber-300/80">{r.runtime === "external" ? "not an Ollama model" : "no tag"}{r.note ? ` — ${r.note}` : ""}</div>
          )}
          {r.pull && r.note ? <div className="text-zinc-500">{r.note}</div> : null}
          {caps(r)}
        </div>
      ))}
    </div>
  )
}
