"use client"

/**
 * Harmonic Resonance AI gateway panel for /brain. Calls /api/harmonic (real model call through glyph compile →
 * spiral recall → anti-drift → return-to-self → memory). Resonance = measured similarity, not truth.
 * Affect = computed state (felt:false). Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { AudioWaveform, Send } from "lucide-react"

const PROVIDERS = ["ollama", "venice", "grok", "gpt", "gemini", "groq"]

export function HarmonicPanel({ headers }: { headers: () => Record<string, string> }) {
  const [status, setStatus] = useState<any>(null)
  const [provider, setProvider] = useState("ollama")
  const [model, setModel] = useState("")
  const [prompt, setPrompt] = useState("")
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)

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
              {res.recall?.length > 0 && <div className="text-[10px] text-zinc-500">recalled: {res.recall.map((h: any) => `${h.logoform}(${h.score})`).join(" ")}</div>}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
