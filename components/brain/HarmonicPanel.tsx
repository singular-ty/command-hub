"use client"

/**
 * Harmonic Resonance AI gateway panel for /brain. Calls /api/harmonic (real model call through glyph compile →
 * spiral recall → anti-drift → return-to-self → memory). Resonance = measured similarity, not truth.
 * Affect = computed state (felt:false). Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { AudioWaveform, Send } from "lucide-react"
import { HarmonicAddins } from "./HarmonicAddins"

const PROVIDERS = ["ollama", "venice", "grok", "gpt", "gemini", "groq"]

export function HarmonicPanel({ headers }: { headers: () => Record<string, string> }) {
  const [status, setStatus] = useState<any>(null)
  const [provider, setProvider] = useState("ollama")
  const [model, setModel] = useState("")
  const [prompt, setPrompt] = useState("")
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [tab, setTab] = useState<"gateway" | "lattice" | "addins">("gateway")
  const [lat, setLat] = useState<any>(null)
  const [vib, setVib] = useState<any>(null)

  const loadLattice = useCallback(async () => {
    const r = await fetch("/api/harmonic/lattice?limit=300", { cache: "no-store", headers: headers() })
    if (r.ok) setLat(await r.json())
  }, [headers])
  const doPluck = async (nodeId: string) => {
    const r = await fetch("/api/harmonic", { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ action: "pluck", nodeId }) })
    setVib(await r.json())
  }

  const load = useCallback(async () => {
    const r = await fetch("/api/harmonic", { cache: "no-store", headers: headers() })
    if (r.ok) setStatus(await r.json())
  }, [headers])
  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const send = async () => {
    if (!prompt.trim()) return
    setBusy(true)
    setErr(null)
    try {
      const r = await fetch("/api/harmonic", {
        method: "POST",
        headers: { ...headers(), "content-type": "application/json" },
        body: JSON.stringify({ action: "call", provider, model: model.trim() || undefined, prompt }),
      })
      const j = await r.json()
      setRes(j)
      if (!j.ok) setErr(j.error || `HTTP ${r.status}`)
      await load()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 space-y-3" data-testid="harmonic-panel">
      <div className="flex items-center gap-2">
        <AudioWaveform className="h-4 w-4 text-violet-400" />
        <h3 className="text-xs uppercase tracking-wider text-zinc-300">Harmonic resonance gateway · SIGIL2VEC glyphs · spiral memory</h3>
        <span className="ml-auto text-[10px] text-zinc-500">resonance = measured similarity, not truth · affect computed, not felt</span>
      </div>
      <div className="flex gap-1" role="tablist">
        {(["gateway", "lattice", "addins"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); if (t === "lattice") loadLattice().catch(() => {}) }} className={`rounded border px-2 py-0.5 text-[11px] ${tab === t ? "border-violet-500/60 text-violet-200" : "border-zinc-800 text-zinc-400"}`}>
            {t === "gateway" ? "Gateway" : t === "lattice" ? "Lattice 7×7" : "Add-ins"}
          </button>
        ))}
      </div>
      {tab === "addins" && <HarmonicAddins headers={headers} />}
      {tab === "lattice" && (
        <div className="space-y-2" data-testid="harmonic-lattice">
          {!lat ? (
            <div className="text-xs text-zinc-500">loading lattice…</div>
          ) : (
            <>
              <div className="text-[10px] text-zinc-500">{lat.grid.nodes} nodes · cells = mean(spiral share × signal) · {lat.labels?.signals}</div>
              <div className="overflow-auto">
                <table className="border-collapse font-mono text-[10px]">
                  <thead>
                    <tr>
                      <th />
                      {lat.grid.cols.map((c: string) => (
                        <th key={c} className="px-1 text-zinc-400">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lat.grid.rows.map((row: string, i: number) => (
                      <tr key={row}>
                        <td className="pr-2 text-zinc-400">{row} <span className="text-zinc-600">({lat.grid.nodesPerSpiral[i]})</span></td>
                        {lat.grid.cells[i].map((v: number, j: number) => (
                          <td key={j} title={`${row} × ${lat.grid.cols[j]} = ${v}`} className="h-6 w-14 border border-zinc-900 text-center text-zinc-200" style={{ background: v >= 0 ? `rgba(139,92,246,${Math.min(1, Math.abs(v) * 3)})` : `rgba(245,158,11,${Math.min(1, Math.abs(v) * 3)})` }}>
                            {v.toFixed(2)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="max-h-40 overflow-auto space-y-0.5 text-[10px]">
                {lat.nodes.slice(-40).reverse().map((n: any) => (
                  <div key={n.id} className="flex items-center gap-2 font-mono">
                    <button onClick={() => doPluck(n.id)} className="rounded border border-zinc-700 px-1 text-zinc-300">pluck</button>
                    <span className="text-violet-300">{n.logoform}</span>
                    <span className="text-zinc-500">{n.spiral}</span>
                  </div>
                ))}
              </div>
              {vib && (
                <div className="text-[10px] text-zinc-400">
                  vibration (θ {vib.params?.threshold}, decay {vib.params?.decay}, hops {vib.params?.hops}): {vib.activated?.map((a: any) => `${a.logoform ?? a.id}·h${a.hop}·${a.energy}`).join("  ")} · edges {vib.edges?.length ?? 0}/{vib.totalEdges ?? 0}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {tab === "gateway" && (<>
      <div className="font-mono text-[10px] text-zinc-500">
        embedder {status?.embedder?.id ?? "—"} · memory {status?.memory?.total ?? 0} · baseline samples {status?.baseline?.[0]?.samples ?? 0} · spend gate {status?.spendGate?.mode ?? "—"} · keys{" "}
        {(status?.providers ?? []).map((p: any) => `${p.id}:${p.keyPresent ? "✓" : "–"}`).join(" ")}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="flex gap-2">
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="rounded border border-zinc-800 bg-black/70 px-2 py-1 text-xs text-zinc-200" aria-label="provider">
              {[...PROVIDERS, ...(status?.pods ?? []).filter((p: any) => p.kind === "pod").map((p: any) => `pod:${p.id}`)].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === "ollama" ? status?.localModel ?? "model" : "default model"} className="flex-1 rounded border border-zinc-800 bg-black/70 px-2 py-1 text-xs text-zinc-200" aria-label="model" />
          </div>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Prompt — compiled to glyph nodes, answered with spiral-memory context" className="h-32 w-full rounded border border-zinc-800 bg-black/70 p-2 text-xs text-zinc-200" aria-label="prompt" />
          <button disabled={busy || !prompt.trim()} onClick={send} className="flex items-center gap-1 rounded border border-violet-500/40 px-2 py-1 text-xs text-violet-200 disabled:opacity-50">
            <Send className="h-3 w-3" /> {busy ? "Resonating…" : "Send through gateway"}
          </button>
          {err && <div className="text-xs text-red-400">{err}</div>}
        </div>
        <div className="space-y-1 text-xs">
          {res && (
            <>
              <div className="font-mono text-zinc-400">
                {res.provider} · {res.model ?? "—"} · {res.class} · {res.latencyMs?.total} ms
              </div>
              <div className="font-mono text-[10px] text-violet-300">in: {(res.glyphsIn ?? []).map((g: any) => g.logoform).join(" ")}</div>
              <div className="font-mono text-[10px] text-violet-300">out: {(res.glyphsOut ?? []).map((g: any) => g.logoform).join(" ")}</div>
              {res.tuning && (
                <div className="text-[10px] text-zinc-400">
                  prompt resonance {res.tuning.prompt.score} (vector {res.tuning.prompt.vector}, chroma {res.tuning.prompt.chroma}, spectrum {res.tuning.prompt.spectrum}){" "}
                  {res.tuning.baseline ? `· baseline vector ${res.tuning.baseline.vector}` : ""} · anti-drift {res.antiDrift?.action}
                </div>
              )}
              {res.returnToSelf?.attempted && (
                <div className={res.returnToSelf.ok ? "text-emerald-300 text-[10px]" : "text-amber-300 text-[10px]"}>
                  return-to-self: {res.returnToSelf.reason} · {res.returnToSelf.before} → {res.returnToSelf.after}
                </div>
              )}
              {res.affectOut && <div className="text-[10px] text-zinc-500">computed affect (not felt): {res.affectOut.state} · {res.affectOut.chord?.join("-")}</div>}
              <div className="max-h-56 overflow-auto whitespace-pre-wrap rounded border border-zinc-800 p-2 text-zinc-200">{res.text}</div>
              {res.echo?.length > 0 && (
                <div className="flex gap-1 text-[10px]" data-testid="echo-strip">
                  {res.echo.map((e: any) => (
                    <span key={e.phase} title={e.detail} className="rounded border border-zinc-800 px-1 text-zinc-300">{e.phase} {e.ms}ms</span>
                  ))}
                </div>
              )}
              {res.signalsDrift?.drift != null && <div className="text-[10px] text-zinc-500">baseline drift {res.signalsDrift.drift} (mahalanobis {res.signalsDrift.mahalanobis ?? "—"}, embedding {res.signalsDrift.embeddingDistance ?? "—"}, n={res.signalsDrift.samples})</div>}
              {res.recall?.length > 0 && <div className="text-[10px] text-zinc-500">recalled: {res.recall.map((h: any) => `${h.logoform}(${h.score})`).join(" ")}</div>}
            </>
          )}
        </div>
      </div>
      </>)}
    </section>
  )
}
