"use client"

/**
 * /echonexus — EchoNexus Prime 42 merged into Command Hub.
 * 12-layer live status, Heimdall router, inter-AI chain, GhostRoot search, bridge policy + approvals + audit,
 * model/node registries (SigPod worker roles), SIGIL2VEC glyph registry, add-ins.
 * Labels are honest: RUNNABLE / PARTIAL / UI-ONLY / MISSING / PLANNED. Similarity is never truth.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { useCallback, useEffect, useState } from "react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"

type Any = Record<string, any>
const TABS = ["Layers", "Router", "Chain", "GhostRoot", "Bridges", "Registries", "Sigils", "Add-ins"] as const
type Tab = (typeof TABS)[number]
const BADGE: Record<string, string> = {
  RUNNABLE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  PARTIAL: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  "UI-ONLY": "bg-sky-500/15 text-sky-200 border-sky-500/40",
  MISSING: "bg-red-500/15 text-red-300 border-red-500/40",
  PLANNED: "bg-zinc-500/15 text-zinc-300 border-zinc-500/40",
  EXTERNAL: "bg-violet-500/15 text-violet-200 border-violet-500/40",
}
function Badge({ s }: { s: string }) {
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] font-mono ${BADGE[s] ?? BADGE.PLANNED}`}>{s}</span>
}
function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded border border-white/10 bg-black/40 p-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ghost-ink)]/70">{title}</h3>
      {children}
    </section>
  )
}
const btn = "rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-40"
const input = "w-full rounded border border-white/15 bg-black/60 px-2 py-1 text-xs text-white"

export default function EchoNexusPage() {
  const [token, setToken] = useState("")
  const [tab, setTab] = useState<Tab>("Layers")
  const [snap, setSnap] = useState<Any | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<Any | null>(null)
  const [role, setRole] = useState("CHAT")
  const [privacy, setPrivacy] = useState<"local-only" | "remote-ok">("local-only")
  const [privateTag, setPrivateTag] = useState(false)
  const [prompt, setPrompt] = useState("In two sentences: what does the EchoNexus Heimdall router do?")
  const [objective, setObjective] = useState("Outline a safe way to add a new local model to the hub and verify it works.")
  const [q, setQ] = useState("SIGIL2VEC")
  const [sigil, setSigil] = useState({ id: "SIGIL-ANCHOR-001", glyph: "⟐", namespace: "echonexus.core", type: "symbolic_anchor", tags: "integrity, continuity, verification", rel: "memory, context, drift_evaluation", definition: "Anchor glyph for continuity checks across models.", version: "0.1.0" })

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const refresh = useCallback(async () => {
    setErr(null)
    try {
      const r = await fetch("/api/echonexus", { cache: "no-store", headers: headers() })
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setSnap(j)
    } catch (e: any) {
      setErr(String(e?.message ?? e))
    }
  }, [headers])
  useEffect(() => {
    refresh()
  }, [refresh])

  const post = useCallback(
    async (body: Any) => {
      setBusy(true)
      setErr(null)
      try {
        const r = await fetch("/api/echonexus", { method: "POST", headers: headers(), body: JSON.stringify(body) })
        const j = await r.json()
        setOut(j)
        if (!r.ok && r.status !== 202) setErr(j?.error || j?.bridge?.reason || `HTTP ${r.status}`)
        return j
      } catch (e: any) {
        setErr(String(e?.message ?? e))
      } finally {
        setBusy(false)
      }
    },
    [headers],
  )
  const ctxTags = privateTag ? ["private"] : []

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="EchoNexus Prime 42" />
        <main className="hub-shell-scroll ghost-grid-bg min-h-0 flex-1 overflow-auto p-4 space-y-4">
          <div className="rounded border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs text-cyan-100/90">
            Your recovered EchoNexus Prime 42 architecture, mapped onto what this hub actually runs on the G18 (RTX 5080). Local-first: PRIVATE context never leaves the machine. Status labels come from live checks plus the 2026-11-29 gap map. Similarity scores are not truth, and frequency/resonance labels are metaphors, not auth.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="password" placeholder="HUB_API_TOKEN (kept in memory only)" className={`${input} max-w-xs`} value={token} onChange={(e) => setToken(e.target.value)} />
            <button className={btn} onClick={refresh}>Refresh</button>
            {err && <span className="text-xs text-red-300">{err}</span>}
          </div>
          <div className="flex flex-wrap gap-1">
            {TABS.map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded px-3 py-1 text-xs ${tab === t ? "bg-cyan-500/25 text-white" : "bg-white/5 text-white/70 hover:bg-white/10"}`}>{t}</button>
            ))}
          </div>

          {tab === "Layers" && (
            <div className="grid gap-3 md:grid-cols-2">
              {[...(snap?.layers ?? []), ...(snap?.mobile ? [snap.mobile] : [])].map((l: Any) => (
                <Box key={l.id} title={`${String(l.n).padStart(2, "0")} · ${l.name} — ${l.role}`}>
                  <div className="mb-2"><Badge s={l.status} /></div>
                  <ul className="space-y-1 text-xs">
                    {l.parts.map((p: Any) => (
                      <li key={p.name} className="flex flex-col gap-0.5">
                        <span className="flex items-center gap-2"><Badge s={p.status} /> {p.name}</span>
                        {p.paths?.length > 0 && <span className="pl-2 font-mono text-[10px] text-white/45">{p.paths.join(" · ")}</span>}
                        {p.note && <span className="pl-2 text-[10px] text-amber-100/60">{p.note}</span>}
                      </li>
                    ))}
                  </ul>
                  {l.live?.length > 0 && (
                    <div className="mt-2 space-y-0.5 border-t border-white/10 pt-1 text-[10px]">
                      {l.live.map((c: Any) => <div key={c.check} className={c.ok ? "text-emerald-300" : "text-amber-300"}>{c.ok ? "●" : "○"} {c.check}: {c.detail}</div>)}
                    </div>
                  )}
                </Box>
              ))}
              {!snap && <div className="text-xs text-white/50">Enter the hub token and press Refresh.</div>}
            </div>
          )}

          {tab === "Router" && (
            <Box title="Heimdall router — GhostRelay + Harmonic gateway + overflow ladder + pods">
              <div className="grid gap-2 md:grid-cols-4">
                <select className={input} value={role} onChange={(e) => setRole(e.target.value)}>{["CHAT", "REASON", "CODE", "VISION", "EMBED", "AUDIO", "IMAGE", "TRAIN"].map((r) => <option key={r}>{r}</option>)}</select>
                <select className={input} value={privacy} onChange={(e) => setPrivacy(e.target.value as any)}><option value="local-only">local-only</option><option value="remote-ok">remote-ok</option></select>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={privateTag} onChange={(e) => setPrivateTag(e.target.checked)} /> PRIVATE context</label>
              </div>
              <textarea className={`${input} mt-2 h-20`} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <div className="mt-2 flex gap-2">
                <button className={btn} disabled={busy} onClick={() => post({ action: "enx.plan", role, privacy, contextTags: ctxTags })}>Plan route</button>
                <button className={btn} disabled={busy} onClick={() => post({ action: "enx.call", role, privacy, contextTags: ctxTags, prompt })}>{busy ? "Calling…" : "Call"}</button>
              </div>
              {out?.plan && (
                <table className="mt-3 w-full text-[11px]">
                  <thead className="text-white/50"><tr><th className="text-left">lane</th><th className="text-left">provider</th><th className="text-left">model</th><th>cost</th><th>leaves machine</th><th className="text-left">reason</th></tr></thead>
                  <tbody>{out.plan.candidates.map((c: Any, i: number) => <tr key={i} className={c.ok ? "text-emerald-200" : "text-white/45"}><td>{c.lane}</td><td>{c.provider}</td><td className="font-mono">{c.model ?? "—"}</td><td className="text-center">{c.costTier}</td><td className="text-center">{c.leavesMachine ? "yes" : "no"}</td><td>{c.reason}</td></tr>)}</tbody>
                </table>
              )}
              {out?.text !== undefined && out?.via !== undefined && <pre className="mt-3 whitespace-pre-wrap rounded bg-black/60 p-2 text-xs">{out.ok ? `[${out.via?.provider} · ${out.via?.model}]\n${out.text}` : `failed: ${out.error}`}</pre>}
            </Box>
          )}

          {tab === "Chain" && (
            <Box title="Inter-AI chain — planner → reasoner → verifier → synthesizer (sealed WhisperMesh envelopes)">
              <textarea className={`${input} h-20`} value={objective} onChange={(e) => setObjective(e.target.value)} />
              <div className="mt-2 flex gap-2">
                <button className={btn} disabled={busy} onClick={() => post({ action: "enx.chain", objective, privacy, contextTags: ctxTags })}>{busy ? "Running seats…" : "Run chain"}</button>
              </div>
              {out?.traceId && (
                <div className="mt-3 space-y-2 text-xs">
                  <div>trace {out.traceId} · {out.verified?.reason} · archived {out.archivedTo ?? "no"}</div>
                  {out.envelopes?.map((e: Any) => (
                    <div key={e.message_id} className="rounded border border-white/10 p-2">
                      <div className="font-mono text-[10px] text-white/50">hop {e.hop} · {e.source} → {e.destination} · {e.task} · sha256 {String(e.integrity.digest).slice(0, 16)}… {e.meta?.model ? `· ${e.meta.model}` : ""}</div>
                      <pre className="mt-1 whitespace-pre-wrap">{e.payload.body}</pre>
                    </div>
                  ))}
                </div>
              )}
              {!out?.traceId && (snap?.chains?.length ?? 0) > 0 && <div className="mt-3 text-xs text-white/60">Recent: {(snap?.chains ?? []).map((c: Any) => c.traceId).join(", ")}</div>}
            </Box>
          )}

          {tab === "GhostRoot" && (
            <Box title="GhostRoot — Ghostlight Vault · Obsidian · SIGIL2VEC · spiral memory · sigils (read-only)">
              <div className="flex gap-2"><input className={input} value={q} onChange={(e) => setQ(e.target.value)} /><button className={btn} disabled={busy} onClick={() => post({ action: "enx.search", q })}>Search</button></div>
              {out?.results && (
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {out.results.map((r: Any) => (
                    <div key={r.source} className="rounded border border-white/10 p-2 text-xs">
                      <div className="mb-1 flex justify-between"><b>{r.source}</b><span className={r.status === "ok" ? "text-emerald-300" : r.status === "empty" ? "text-white/50" : "text-amber-300"}>{r.status} · {r.ms}ms</span></div>
                      <div className="mb-1 text-[10px] text-white/40">score: {r.scoreKind}</div>
                      {r.error && <div className="text-amber-200/80">{r.error}</div>}
                      {r.hits.map((h: Any) => <div key={h.ref} className="mb-1"><div className="font-mono text-[10px] text-cyan-200/70">{h.ref}{h.score != null ? ` · ${h.score}` : ""}</div><div>{h.snippet}</div></div>)}
                    </div>
                  ))}
                </div>
              )}
            </Box>
          )}

          {tab === "Bridges" && (
            <div className="grid gap-3 md:grid-cols-2">
              <Box title={`Policy — default ${snap?.policy?.default_access ?? "?"}`}>
                {snap?.policyError && <div className="text-xs text-red-300">{snap.policyError}</div>}
                {Object.entries(snap?.policy?.bridges ?? {}).map(([id, b]: [string, any]) => (
                  <div key={id} className="mb-2 text-xs"><b>{id}</b> <span className="text-white/45">{b.description}</span>
                    <div className="flex flex-wrap gap-1 pt-0.5">{Object.entries(b.actions).map(([a, v]: [string, any]) => <span key={a} className={`rounded px-1 text-[10px] ${v === "permitted" ? "bg-emerald-500/15" : v === "denied" ? "bg-red-500/15" : "bg-amber-500/15"}`}>{a}: {v}</span>)}</div>
                  </div>
                ))}
              </Box>
              <Box title={`Pending approvals (${snap?.approvals?.length ?? 0}) · audit chain ${snap?.audit?.verify?.ok ? "intact" : "BROKEN"} (${snap?.audit?.verify?.rows ?? 0} rows)`}>
                {(snap?.approvals ?? []).map((a: Any) => (
                  <div key={a.id} className="mb-2 flex items-center justify-between gap-2 text-xs">
                    <span>{a.subject} → {a.bridge}.{a.action} <span className="text-white/40">exp {new Date(a.expiresAt).toLocaleTimeString()}</span></span>
                    <span className="flex gap-1"><button className={btn} onClick={async () => { await post({ action: "enx.policy.approve", id: a.id }); refresh() }}>Approve</button><button className={btn} onClick={async () => { await post({ action: "enx.policy.reject", id: a.id }); refresh() }}>Reject</button></span>
                  </div>
                ))}
                <div className="mt-2 max-h-64 overflow-auto font-mono text-[10px] text-white/55">
                  {(snap?.audit?.recent ?? []).slice().reverse().map((r: Any) => <div key={r.hash}>{r.at?.slice(11, 19)} {r.kind} {r.subject ?? ""} {r.bridge}.{r.action} → {r.verdict ?? r.decision} ({r.reason ?? ""})</div>)}
                </div>
              </Box>
            </div>
          )}

          {tab === "Registries" && (
            <div className="grid gap-3 md:grid-cols-2">
              <Box title={`SigPod worker roles · Ollama ${snap?.roster?.ollamaUp ? "up" : "down"}`}>
                {snap?.registryError && <div className="text-xs text-red-300">{snap.registryError}</div>}
                {(snap?.roster?.roles ?? []).map((r: Any) => <div key={r.role} className="flex items-center gap-2 text-xs"><Badge s={r.status} /> <b className="w-16">{r.role}</b> <span className="font-mono text-white/70">{r.pick ?? "—"}</span>{r.note && <span className="text-[10px] text-white/40">{r.note}</span>}</div>)}
                <div className="mt-3 text-xs font-semibold">Models (MODEL_REGISTRY.yaml vs live)</div>
                {(snap?.roster?.models ?? []).map((m: Any) => <div key={m.name} className="text-xs"><span className={m.presence === "present" ? "text-emerald-300" : "text-red-300"}>{m.presence}</span> <span className="font-mono">{m.name}</span> <span className="text-white/40">{m.roles.join("/")}</span></div>)}
                {(snap?.roster?.unregistered?.length ?? 0) > 0 && <div className="mt-1 text-[10px] text-white/50">present but not in registry: {(snap?.roster?.unregistered ?? []).join(", ")}</div>}
              </Box>
              <Box title="Nodes (NODE_REGISTRY.yaml)">
                {(snap?.nodes?.active ?? []).map((n: Any) => <div key={n.id} className="mb-1 text-xs"><Badge s="RUNNABLE" /> <b>{n.label}</b> <div className="pl-2 text-white/50">{n.role} · {n.gpu}</div></div>)}
                {(snap?.nodes?.planned ?? []).map((n: Any) => <div key={n.id} className="mb-1 text-xs"><Badge s="PLANNED" /> {n.label}</div>)}
                <div className="mt-2 text-xs font-semibold text-white/60">Retired (history)</div>
                {(snap?.nodes?.retired ?? []).map((n: Any) => <div key={n.id} className="text-[11px] text-white/45">{n.label} — {n.was}</div>)}
                <div className="mt-2 text-xs font-semibold text-white/60">Historical model roster (reference only)</div>
                <div className="text-[10px] text-white/40">{(snap?.historicalRoster ?? []).map((h: Any) => h.name).join(" · ")}</div>
              </Box>
              <Box title="Σ3D-SYMTRAIN trained packs (compute-fabric, sha256 verified)">
                {(snap?.probes?.trainedPacks ?? []).length === 0 && <div className="text-xs text-white/50">No trained packs registered yet.</div>}
                {(snap?.probes?.trainedPacks ?? []).map((p: Any) => <div key={p.runId} className="text-xs"><span className={p.verified ? "text-emerald-300" : "text-red-300"}>{p.verified ? "verified" : "unverified"}</span> <span className="font-mono">{p.runId}</span> {p.model} · {p.glyphs} glyphs · test {p.testAccuracy ?? "?"} (chance {p.chance ?? "?"})</div>)}
              </Box>
            </div>
          )}

          {tab === "Sigils" && (
            <div className="grid gap-3 md:grid-cols-2">
              <Box title="Register glyph entity (operator; agents need bridge approval)">
                {(["id", "glyph", "namespace", "type", "tags", "rel", "version"] as const).map((k) => <input key={k} className={`${input} mb-1`} placeholder={k} value={(sigil as Any)[k]} onChange={(e) => setSigil({ ...sigil, [k]: e.target.value })} />)}
                <textarea className={`${input} h-16`} value={sigil.definition} onChange={(e) => setSigil({ ...sigil, definition: e.target.value })} />
                <button className={`${btn} mt-2`} disabled={busy} onClick={async () => { await post({ action: "enx.sigil.register", embed: true, entity: { id: sigil.id, glyph: sigil.glyph, namespace: sigil.namespace, type: sigil.type, semantic_tags: sigil.tags.split(",").map((s) => s.trim()), relationships: sigil.rel.split(",").map((s) => s.trim()), definition: sigil.definition, version: sigil.version } }); refresh() }}>Register</button>
              </Box>
              <Box title={`Registry (${snap?.sigils?.length ?? 0})`}>
                {(snap?.sigils ?? []).map((e: Any) => <div key={e.id} className="mb-1 text-xs"><span className="text-lg">{e.glyph}</span> <b>{e.id}</b> v{e.version} <span className={e.integrityOk ? "text-emerald-300" : "text-red-300"}>{e.integrityOk ? "sha256 ok" : "integrity FAIL"}</span><div className="pl-6 text-white/50">{e.semantic_tags.join(", ")} · {e.embedding_ref ?? "no embedding"}</div></div>)}
              </Box>
            </div>
          )}

          {tab === "Add-ins" && (
            <Box title="EchoNexus add-ins (built-in, one-click)">
              <button className={btn} disabled={busy} onClick={async () => { await post({ action: "enx.addin", id: "echonexus-prime42", enabled: true }); refresh() }}>Install all (one click)</button>
              <div className="mt-2 space-y-2">
                {(snap?.addins ?? []).map((a: Any) => (
                  <div key={a.id} className="flex items-start justify-between gap-2 rounded border border-white/10 p-2 text-xs">
                    <div><b>{a.name}</b> <span className="text-white/40">{a.id}{a.requires.length ? ` · needs ${a.requires.join(", ")}` : ""}</span><div className="text-white/60">{a.description}</div></div>
                    <button className={btn} disabled={busy} onClick={async () => { await post({ action: "enx.addin", id: a.id, enabled: !a.state?.enabled }); refresh() }}>{a.state?.enabled ? "Disable" : "Enable"}</button>
                  </div>
                ))}
              </div>
            </Box>
          )}
        </main>
      </div>
    </div>
  )
}
