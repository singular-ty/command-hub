"use client"

/**
 * Overflow ladder panel for /compute (G18, 2026-11-29). BLACKFRAME styling (ghost-line borders,
 * black panels, mono readouts). Reads /api/overflow (hub token attached by HubAuthFetch).
 * Shows each rung honestly: up / down / blocked (spend gate) / refused (public URL) / unconfigured.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { Layers, Lock, RefreshCw, Send, ShieldCheck } from "lucide-react"

type Rung = {
  id: "local-ollama" | "runpod-tunnel" | "runpod-api"
  label: string
  order: number
  url: string | null
  envVar: string | null
  tier: string
  state: "unconfigured" | "refused" | "blocked" | "up" | "down"
  latencyMs: number | null
  models: string[]
  error?: string
  gate: { allowed: boolean; reason: string }
}

type Status = {
  ok: boolean
  spendGate: { mode: string; approved: boolean; gateFile: string; gateFilePresent: boolean; budgetUsd: number | null; expiresAt: string | null; reason: string }
  rungs: Rung[]
  firstUp: string | null
  note: string
  error?: string
}

type Attempt = { rung: string; outcome: string; reason: string; latencyMs: number | null }

const STATE_TONE: Record<Rung["state"], string> = {
  up: "text-emerald-400 border-emerald-500/40",
  down: "text-rose-400 border-rose-500/40",
  blocked: "text-amber-300 border-amber-500/40",
  refused: "text-rose-300 border-rose-500/40",
  unconfigured: "text-zinc-400 border-zinc-600",
}

export function OverflowLadderPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [prompt, setPrompt] = useState("Reply with the single word OK.")
  const [startAt, setStartAt] = useState<string>("")
  const [out, setOut] = useState<{ text: string; rung: string | null; model: string | null; attempts: Attempt[]; error?: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/overflow", { cache: "no-store" })
      const j = (await r.json()) as Status
      if (!r.ok) {
        setErr(j.error || `HTTP ${r.status}${r.status === 401 ? " — store the hub token in Settings" : ""}`)
        return
      }
      setErr(null)
      setStatus(j)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 15000)
    return () => clearInterval(t)
  }, [refresh])

  async function run() {
    setBusy(true)
    setOut(null)
    try {
      const r = await fetch("/api/overflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", prompt, startAt: startAt || undefined }),
      })
      const j = await r.json()
      setOut({ text: j.text || "", rung: j.rung ?? null, model: j.model ?? null, attempts: j.attempts || [], error: j.error })
    } catch (e) {
      setOut({ text: "", rung: null, model: null, attempts: [], error: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const gate = status?.spendGate

  return (
    <section className="rounded border border-[color:var(--ghost-line)] bg-black/40" data-testid="overflow-ladder">
      <header className="flex flex-wrap items-center gap-2 border-b border-[color:var(--ghost-line)] px-3 py-2">
        <Layers className="h-4 w-4 text-sky-400" />
        <h2 className="text-sm font-semibold">Overflow ladder</h2>
        <span className="text-[10px] text-zinc-500">local first → private tunnel → paid (gated)</span>
        <button type="button" onClick={() => void refresh()} className="ghost-btn ml-auto inline-flex items-center gap-1.5" aria-label="Refresh overflow ladder">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </header>

      {err && <div className="border-b border-[color:var(--ghost-line)] px-3 py-2 font-mono text-xs text-rose-300">{err}</div>}

      {gate && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[color:var(--ghost-line)] px-3 py-2 text-xs" data-testid="spend-gate">
          {gate.approved ? <ShieldCheck className="h-3.5 w-3.5 text-amber-300" /> : <Lock className="h-3.5 w-3.5 text-emerald-400" />}
          <span className="font-mono uppercase tracking-wide text-zinc-200">spend_gate: {gate.mode}</span>
          {gate.budgetUsd != null && <span className="text-zinc-400">budget ${gate.budgetUsd}</span>}
          {gate.expiresAt && <span className="text-zinc-400">expires {gate.expiresAt}</span>}
          <span className="min-w-0 basis-full truncate text-[11px] text-zinc-500 sm:basis-auto" title={gate.reason}>
            {gate.reason}
          </span>
        </div>
      )}

      <ol className="grid grid-cols-1 gap-2 p-3 xl:grid-cols-3">
        {(status?.rungs || []).map((r) => (
          <li key={r.id} className="flex min-w-0 flex-col gap-1 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3" data-testid={`rung-${r.id}`}>
            <div className="flex items-start gap-2">
              <span className="pt-0.5 font-mono text-[10px] text-zinc-500">R{r.order}</span>
              <span className="min-w-0 flex-1 break-words text-sm leading-snug text-zinc-100" data-title>{r.label}</span>
              <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wide ${STATE_TONE[r.state]}`}>{r.state}</span>
            </div>
            <div className="truncate font-mono text-[11px] text-zinc-400" title={r.url || ""}>
              {r.url || "—"} {r.envVar ? <span className="text-zinc-600">({r.envVar})</span> : null}
            </div>
            <div className="flex flex-wrap gap-x-3 text-[11px] text-zinc-400">
              <span>tier <span className="text-zinc-200">{r.tier}</span></span>
              {r.latencyMs != null && <span>{r.latencyMs} ms</span>}
              {r.models.length > 0 && <span>{r.models.length} models</span>}
            </div>
            {r.models.length > 0 && (
              <div className="truncate font-mono text-[10px] text-zinc-500" title={r.models.join(", ")}>
                {r.models.slice(0, 4).join(" · ")}
                {r.models.length > 4 ? " …" : ""}
              </div>
            )}
            {(r.error || (!r.gate.allowed && r.state !== "up")) && (
              <div className="line-clamp-2 text-[11px] text-amber-200/80" title={r.error || r.gate.reason}>
                {r.error || r.gate.reason}
              </div>
            )}
          </li>
        ))}
        {!status && !err && <li className="p-2 text-xs text-zinc-500">Probing rungs…</li>}
      </ol>

      <div className="space-y-2 border-t border-[color:var(--ghost-line)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="ghost-input min-w-0 flex-1 rounded border border-[color:var(--ghost-line)] bg-black/60 px-2 py-1.5 font-mono text-xs text-zinc-100"
            aria-label="Overflow test prompt"
          />
          <select
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="rounded border border-[color:var(--ghost-line)] bg-black/60 px-2 py-1.5 text-xs text-zinc-200"
            aria-label="Start at rung"
          >
            <option value="">start at R0 (local)</option>
            <option value="runpod-tunnel">start at R1 (tunnel)</option>
            <option value="runpod-api">start at R2 (paid)</option>
          </select>
          <button type="button" onClick={() => void run()} disabled={busy || !prompt.trim()} className="ghost-btn inline-flex items-center gap-1.5">
            <Send className="h-3.5 w-3.5" />
            {busy ? "Walking ladder…" : "Test ladder"}
          </button>
        </div>
        {out && (
          <div className="space-y-1 rounded border border-[color:var(--ghost-line)] bg-black/60 p-2 font-mono text-xs" data-testid="ladder-result">
            {out.text ? (
              <div className="text-zinc-100">
                <span className="text-emerald-400">{out.rung}</span> · {out.model}: {out.text.slice(0, 400)}
              </div>
            ) : (
              <div className="text-rose-300">{out.error || "no answer"}</div>
            )}
            {out.attempts.map((a, i) => (
              <div key={i} className="text-[11px] text-zinc-500">
                {a.rung} → {a.outcome} · {a.reason}
                {a.latencyMs != null ? ` · ${a.latencyMs} ms` : ""}
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-zinc-500">
          Tunnel: <code className="text-zinc-300">scripts/overflow/start-tunnel.ps1</code> then set{" "}
          <code className="text-zinc-300">RUNPOD_OLLAMA_URL=http://host.docker.internal:11435</code>. Paid rungs need{" "}
          <code className="text-zinc-300">local-data/spend-gate.allow</code>. One account, no rotation. See docs/OVERFLOW_LADDER.md.
        </p>
      </div>
    </section>
  )
}
