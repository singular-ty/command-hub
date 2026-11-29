"use client"

/**
 * /companion — chat with the hub's local AI twin. Opens straight into chat with the config pre-filled from the server
 * (model, persona, encrypted memory on). Operator-only controls (approvals, permission toggles, add-ins, curriculum)
 * use the hub token stored under "hub-api-token" (shared with the rest of the hub).
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { Brain, Check, Code2, GraduationCap, KeyRound, Mic, MicOff, Package, Send, Shield, Sparkles, X } from "lucide-react"
import { useSpeechRecognition } from "@/lib/voice/useSpeechRecognition"

type Grant = { mode: "off" | "ask" | "auto"; updatedAt: string | null; expiresAt: string | null }
type Action = { id: string; tool: string; cap: string | null; args: Record<string, unknown>; why: string | null; status: string; reason?: string; result?: unknown }
type Msg = { id: number; role: "operator" | "companion" | "system"; text: string; meta?: string; glyphs?: string; ok?: boolean }
type Status = {
  ok: boolean
  auth: string
  config: { name: string; model: string; ollamaUp: boolean; installedModels: string[]; memory: { encrypted: boolean }; sandbox: { tokenPresent: boolean }; keys: Record<string, boolean> }
  models: { chat: { model: string; reason: string }; dev: { model: string; reason: string } }
  grants: Record<string, Grant>
  capabilities: Record<string, { label: string; destructive: boolean }>
  pending: Action[]
  recentActions: Action[]
  growth: Record<string, number | string>
  history: Array<{ at: number; role: string; text: string }>
  knowledge: { chunks: number; packs: Record<string, number>; retrieval: string; scrubReport: { ok?: boolean; totals?: { redactions: number } } | null }
  sandbox: { ok: boolean; detail: string; shells?: string[] }
  symtrain: { verifiedPack: string | null; testAccuracy: number | null; gate: string }
  addins: { bundle: string; addins: Array<{ id: string; name: string; status: string; installer: string | null; state: { installed: boolean; enabled: boolean; lastInstall?: { ok: boolean } } }> }
  curriculum: { lessons: number; latest: { firstTryPass: number; afterRetryPass: number; graded: number; lessons: number; finished: string; results: Array<{ id: string; first: { pass: boolean; detail: string }; retry?: { pass: boolean; detail: string } }> } | null; questions: Array<{ lesson: string; question: string }> }
}

const TOKEN_KEY = "hub-api-token"
const tab = (a: boolean) => `rounded px-2 py-1 text-[11px] uppercase tracking-wider ${a ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`

export function CompanionConsole() {
  const [status, setStatus] = useState<Status | null>(null)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [devMode, setDevMode] = useState(false)
  const [token, setToken] = useState("")
  const [panel, setPanel] = useState<"approvals" | "permissions" | "growth" | "addins" | "curriculum" | "settings">("approvals")
  const [note, setNote] = useState("")
  const nextId = useRef(1)
  const endRef = useRef<HTMLDivElement | null>(null)
  const voiceRef = useRef<{ rms: number; pitchHz: number } | null>(null)

  useEffect(() => {
    try {
      setToken(localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem("companion-hub-token") || "")
    } catch {
      /* ignore */
    }
  }, [])

  const hdr = useCallback((): Record<string, string> => ({ "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }), [token])

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/companion/ai", { headers: hdr(), cache: "no-store" })
      const d = await r.json()
      if (!r.ok || d.ok === false) throw new Error(d.error || d.detail || `HTTP ${r.status}`)
      setStatus(d)
      setStatusErr(null)
      setMsgs((cur) => (cur.length ? cur : (d.history as Status["history"]).filter((h) => h.role !== "action").map((h) => ({ id: nextId.current++, role: h.role === "operator" ? "operator" : "companion", text: h.text }))))
    } catch (e) {
      setStatusErr(e instanceof Error ? e.message : String(e))
    }
  }, [hdr])

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [msgs])

  const relayControls = (actions: Action[]) => {
    for (const a of actions) {
      if (a.tool !== "sf.control" || a.status !== "done") continue
      const relay = (a.result as { relay?: { command: string; target: string } })?.relay
      if (!relay) continue
      try {
        new BroadcastChannel("companion-control").postMessage(relay)
      } catch {
        /* ignore */
      }
      if (relay.command === "navigate" && relay.target.startsWith("/")) window.open(relay.target, "_blank", "noopener")
    }
  }

  const send = useCallback(
    async (raw: string, channel: "chat" | "voice" = "chat") => {
      const t = raw.trim()
      if (!t || busy) return
      setBusy(true)
      setText("")
      setMsgs((m) => [...m, { id: nextId.current++, role: "operator", text: t }])
      try {
        const r = await fetch("/api/companion/ai", { method: "POST", headers: hdr(), body: JSON.stringify({ action: "message", text: t, devMode, channel, voice: channel === "voice" ? voiceRef.current : null }) })
        const d = await r.json()
        if (r.status === 401 || r.status === 403) throw new Error("Not authorized — open from http://127.0.0.1:3100/companion or add the hub token in Settings.")
        const pend = (d.actions as Action[] | undefined)?.filter((a) => a.status === "pending").length ?? 0
        const refused = (d.actions as Action[] | undefined)?.filter((a) => a.status === "refused").map((a) => `${a.tool}: ${a.reason}`) ?? []
        const meta = [d.model ? `${d.lane} · ${d.model}` : null, d.tone ? `tone ${d.tone.label}` : null, d.knowledge?.length ? `${d.knowledge.length} sources` : null, d.recall?.length ? `${d.recall.length} memories recalled` : null, d.learned ? "learned your answer" : null, pend ? `${pend} action(s) awaiting approval` : null, d.latencyMs ? `${(d.latencyMs / 1000).toFixed(1)}s` : null].filter(Boolean).join(" · ")
        setMsgs((m) => [
          ...m,
          { id: nextId.current++, role: "companion", text: d.ok ? d.reply : `Model error: ${d.error ?? "unknown"}`, ok: d.ok, meta: meta + (refused.length ? `\nrefused: ${refused.join("; ")}` : "") + (d.knowledge?.length ? `\nsources: ${d.knowledge.map((k: { source: string }) => k.source).slice(0, 4).join(", ")}` : ""), glyphs: (d.glyphsOut ?? []).map((g: { logoform: string }) => g.logoform).slice(0, 8).join(" ") },
        ])
        relayControls((d.actions as Action[]) ?? [])
        if (pend) setPanel("approvals")
        void load()
      } catch (e) {
        setMsgs((m) => [...m, { id: nextId.current++, role: "system", text: e instanceof Error ? e.message : String(e), ok: false }])
      } finally {
        setBusy(false)
      }
    },
    [busy, devMode, hdr, load],
  )

  // voice: speech-to-text plus measured energy/pitch from the mic (WebAudio analyser)
  const audioRef = useRef<{ ctx: AudioContext; stream: MediaStream; raf: number } | null>(null)
  const startMeter = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const ctx = new AudioContext()
      const an = ctx.createAnalyser()
      an.fftSize = 2048
      ctx.createMediaStreamSource(stream).connect(an)
      const buf = new Float32Array(an.fftSize)
      let n = 0, rmsSum = 0, pitchSum = 0, pitchN = 0
      const tick = () => {
        an.getFloatTimeDomainData(buf)
        let s = 0
        for (const v of buf) s += v * v
        const rms = Math.sqrt(s / buf.length)
        if (rms > 0.01) {
          let best = 0, bestLag = 0
          for (let lag = Math.floor(ctx.sampleRate / 500); lag < Math.floor(ctx.sampleRate / 70); lag++) {
            let c = 0
            for (let i = 0; i + lag < buf.length; i++) c += buf[i] * buf[i + lag]
            if (c > best) { best = c; bestLag = lag }
          }
          if (bestLag) { pitchSum += ctx.sampleRate / bestLag; pitchN++ }
          rmsSum += rms; n++
        }
        voiceRef.current = n ? { rms: rmsSum / n, pitchHz: pitchN ? pitchSum / pitchN : 0 } : null
        audioRef.current!.raf = requestAnimationFrame(tick)
      }
      audioRef.current = { ctx, stream, raf: requestAnimationFrame(tick) }
    } catch {
      voiceRef.current = null
    }
  }
  const stopMeter = () => {
    const a = audioRef.current
    if (!a) return
    cancelAnimationFrame(a.raf)
    a.stream.getTracks().forEach((t) => t.stop())
    void a.ctx.close()
    audioRef.current = null
  }
  const rec = useSpeechRecognition({ continuous: false, interimResults: true, onFinal: (t: string) => { stopMeter(); void send(t, "voice") } })

  const op = useCallback(
    async (body: Record<string, unknown>) => {
      if (!token) {
        setNote("Operator actions need the hub token — add it in Settings.")
        setPanel("settings")
        return null
      }
      const r = await fetch("/api/companion/ai", { method: "POST", headers: hdr(), body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      setNote(d.ok === false ? `Refused: ${d.error ?? r.status}` : "")
      void load()
      return d
    },
    [hdr, load, token],
  )

  const decideAction = async (id: string, approve: boolean) => {
    const d = await op({ action: "decide", id, approve })
    if (d?.followUp?.reply) setMsgs((m) => [...m, { id: nextId.current++, role: "companion", text: d.followUp.reply, meta: `after ${approve ? "approval" : "denial"} of ${d.action?.tool}`, ok: d.followUp.ok }])
    if (d?.action) relayControls([d.action])
  }

  const s = status
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <section className="flex min-h-[70vh] flex-col rounded border border-zinc-800 bg-black/40">
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
          <Brain size={14} className="text-violet-300" />
          <span className="font-semibold text-zinc-200">{s?.config.name ?? "Companion"}</span>
          {s ? (
            <>
              <span className={`rounded px-1.5 py-0.5 font-mono ${s.config.ollamaUp ? "bg-emerald-950 text-emerald-300" : "bg-rose-950 text-rose-300"}`}>{s.config.ollamaUp ? "local model up" : "Ollama unreachable"}</span>
              <span className="font-mono">chat: {s.models.chat.model}</span>
              <span className="font-mono">dev: {s.models.dev.model}</span>
              <span className="rounded bg-zinc-900 px-1.5 py-0.5">memory: encrypted spiral · {String(s.growth.glyphMemories)} glyphs</span>
              <span className="rounded bg-zinc-900 px-1.5 py-0.5">knowledge: {s.knowledge.chunks} chunks</span>
              <span className="rounded bg-zinc-900 px-1.5 py-0.5">auth: {s.auth}</span>
            </>
          ) : (
            <span>{statusErr ? `status error: ${statusErr}` : "loading…"}</span>
          )}
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {msgs.length === 0 ? (
            <div className="rounded border border-dashed border-zinc-800 p-4 text-sm text-zinc-400">
              Ready. Type below and press Enter. This is your local AI twin running on your own GPU through the Harmonic Resonance brain — it remembers (encrypted), asks you questions to learn, and can act in the hub only through capabilities you grant on the right.
            </div>
          ) : null}
          {msgs.map((m) => (
            <div key={m.id} className={m.role === "operator" ? "ml-auto max-w-[85%]" : "max-w-[92%]"}>
              <div className={`whitespace-pre-wrap rounded px-3 py-2 text-sm leading-relaxed ${m.role === "operator" ? "bg-zinc-800 text-zinc-100" : m.role === "system" ? "border border-rose-900 bg-rose-950/40 text-rose-200" : m.ok === false ? "border border-rose-900 bg-black/60 text-rose-200" : "border border-zinc-800 bg-black/60 text-zinc-200"}`}>{m.text}</div>
              {m.glyphs ? <div className="mt-1 font-mono text-[10px] text-violet-300/70">{m.glyphs}</div> : null}
              {m.meta ? <div className="mt-0.5 whitespace-pre-wrap text-[10px] text-zinc-500">{m.meta}</div> : null}
            </div>
          ))}
          {busy ? <div className="text-xs text-zinc-500">thinking on the local GPU…</div> : null}
          <div ref={endRef} />
        </div>
        <div className="border-t border-zinc-800 p-3">
          <div className="flex items-end gap-2">
            <textarea
              autoFocus
              rows={2}
              className="ghost-input min-h-[48px] flex-1 resize-y rounded border border-zinc-700 bg-black/60 px-3 py-2 text-sm"
              placeholder={devMode ? "Dev mode: ask it to read, change, test hub code…" : "Talk to your companion…"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  void send(text)
                }
              }}
            />
            <button type="button" className="ghost-btn" title="Voice (mic + tone)" disabled={!rec.supported} onClick={() => (rec.listening ? (rec.stop(), stopMeter()) : (void startMeter(), rec.start()))}>
              {rec.listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <button type="button" className="ghost-btn" disabled={busy || !text.trim()} onClick={() => void send(text)}>
              <Send size={15} />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-3 text-[11px] text-zinc-500">
            <label className="flex cursor-pointer items-center gap-1">
              <input type="checkbox" checked={devMode} onChange={(e) => setDevMode(e.target.checked)} />
              <Code2 size={12} /> Dev mode (coder model + dev tools)
            </label>
            <span>Enter to send · Shift+Enter for a new line</span>
          </div>
        </div>
      </section>

      <aside className="space-y-3">
        <div className="flex flex-wrap gap-1 rounded border border-zinc-800 bg-black/40 p-1">
          {(["approvals", "permissions", "growth", "addins", "curriculum", "settings"] as const).map((p) => (
            <button key={p} type="button" className={tab(panel === p)} onClick={() => setPanel(p)}>
              {p}
              {p === "approvals" && s?.pending.length ? ` (${s.pending.length})` : ""}
            </button>
          ))}
        </div>
        {note ? <div className="rounded border border-amber-900 bg-amber-950/30 p-2 text-xs text-amber-200">{note}</div> : null}

        {panel === "approvals" && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center gap-1 text-zinc-300"><Shield size={13} /> Pending actions (you approve each one)</div>
            {!s?.pending.length ? <div className="text-zinc-500">Nothing waiting.</div> : null}
            {s?.pending.map((a) => (
              <div key={a.id} className="rounded border border-amber-900/60 bg-black/50 p-2">
                <div className="font-mono text-amber-200">{a.tool}</div>
                <div className="text-zinc-400">{a.why}</div>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[10px] text-zinc-500">{JSON.stringify(a.args, null, 1)}</pre>
                <div className="mt-1 flex gap-2">
                  <button type="button" className="ghost-btn !py-1 text-emerald-300" onClick={() => void decideAction(a.id, true)}><Check size={12} /> Approve</button>
                  <button type="button" className="ghost-btn !py-1 text-rose-300" onClick={() => void decideAction(a.id, false)}><X size={12} /> Deny</button>
                </div>
              </div>
            ))}
            <div className="pt-1 text-zinc-500">Recent</div>
            {s?.recentActions.slice(0, 8).map((a) => (
              <div key={a.id} className="font-mono text-[10px] text-zinc-500">{a.tool} · {a.status}{a.reason ? ` · ${a.reason}` : ""}</div>
            ))}
          </div>
        )}

        {panel === "permissions" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-1"><KeyRound size={13} /> Capabilities (default OFF)</span>
              <button type="button" className="ghost-btn !py-0.5 text-rose-300" onClick={() => void op({ action: "revoke_all" })}>Revoke all</button>
            </div>
            {Object.entries(s.capabilities).map(([cap, c]) => (
              <div key={cap} className="rounded border border-zinc-800 p-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-zinc-200">{cap}</span>
                  <span className="flex gap-1">
                    {(["off", "ask", "auto"] as const).map((m) => (
                      <button key={m} type="button" disabled={m === "auto" && c.destructive} className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${s.grants[cap]?.mode === m ? (m === "off" ? "bg-zinc-700 text-zinc-100" : m === "ask" ? "bg-amber-800 text-amber-100" : "bg-emerald-800 text-emerald-100") : "bg-zinc-900 text-zinc-500"} disabled:opacity-30`} onClick={() => void op({ action: "grant", cap, mode: m })}>
                        {m}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="mt-1 text-zinc-500">{c.label}{s.grants[cap]?.expiresAt ? ` · auto until ${new Date(s.grants[cap].expiresAt!).toLocaleTimeString()}` : ""}</div>
              </div>
            ))}
            <div className="text-zinc-500">ask = it proposes, you approve each action · auto = runs without asking until it expires (non-destructive only) · every step is in the signed audit log.</div>
          </div>
        )}

        {panel === "growth" && s && (
          <div className="space-y-1 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <div className="flex items-center gap-1"><Sparkles size={13} className="text-violet-300" /> Growth (measured)</div>
            {Object.entries(s.growth).filter(([k]) => k !== "label").map(([k, v]) => (
              <div key={k} className="flex justify-between font-mono"><span className="text-zinc-500">{k}</span><span>{String(v)}</span></div>
            ))}
            <div className="pt-1 text-zinc-500">{String(s.growth.label)}</div>
            <div className="pt-2 text-zinc-400">SYMTRAIN pack: {s.symtrain.verifiedPack ? `${s.symtrain.verifiedPack} · test acc ${s.symtrain.testAccuracy} · gate ${s.symtrain.gate}` : "no verified pack registered (gate: none)"}</div>
            <div className="text-zinc-400">Knowledge: {Object.entries(s.knowledge.packs).map(([k, v]) => `${k} ${v}`).join(" · ") || "not built"} ({s.knowledge.retrieval})</div>
            <div className="text-zinc-400">Scrub: {s.knowledge.scrubReport ? `${s.knowledge.scrubReport.ok ? "PASS" : "FAIL"} · ${s.knowledge.scrubReport.totals?.redactions ?? 0} redactions` : "not built"}</div>
            <div className="text-zinc-400">Sandbox: {s.sandbox.ok ? `up (${(s.sandbox.shells ?? []).join(", ")})` : s.sandbox.detail}</div>
          </div>
        )}

        {panel === "addins" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-1"><Package size={13} /> Add-ins</span>
              <button type="button" className="ghost-btn !py-0.5" onClick={() => void op({ action: "addin", id: s.addins.bundle, op: "install" })}>Install all</button>
            </div>
            {s.addins.addins.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded border border-zinc-800 p-2">
                <div>
                  <div className="text-zinc-200">{a.name}</div>
                  <div className="font-mono text-[10px] text-zinc-500">{a.id} · {a.status}{a.state.lastInstall ? ` · last install ${a.state.lastInstall.ok ? "ok" : "failed"}` : ""}</div>
                </div>
                <button type="button" className="ghost-btn !py-0.5" onClick={() => void op({ action: "addin", id: a.id, op: "install" })}>{a.installer ? "Install / refresh" : a.state.enabled ? "Enabled" : "Enable"}</button>
              </div>
            ))}
          </div>
        )}

        {panel === "curriculum" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1"><GraduationCap size={13} /> Socratic curriculum ({s.curriculum.lessons} lessons)</span>
              <button type="button" className="ghost-btn !py-0.5" disabled={busy} onClick={async () => { setBusy(true); await op({ action: "curriculum_run" }); setBusy(false) }}>Run</button>
            </div>
            {s.curriculum.latest ? (
              <>
                <div>Last run {new Date(s.curriculum.latest.finished).toLocaleString()}: first try {s.curriculum.latest.firstTryPass}/{s.curriculum.latest.graded} · after retry {s.curriculum.latest.afterRetryPass}/{s.curriculum.latest.graded} graded</div>
                {s.curriculum.latest.results.map((r) => (
                  <div key={r.id} className="font-mono text-[10px]"><span className={r.first.pass ? "text-emerald-300" : r.retry?.pass ? "text-amber-300" : "text-rose-300"}>{r.first.pass ? "PASS" : r.retry?.pass ? "PASS(retry)" : "FAIL"}</span> {r.id} — {r.retry?.detail ?? r.first.detail}</div>
                ))}
              </>
            ) : (
              <div className="text-zinc-500">No run yet.</div>
            )}
            {s.curriculum.questions.length ? <div className="pt-1 text-zinc-400">Questions it filed for you:</div> : null}
            {s.curriculum.questions.map((q, i) => (
              <div key={i} className="text-zinc-400">• {q.question}</div>
            ))}
          </div>
        )}

        {panel === "settings" && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">Hub token (for approvals, permissions, add-ins)</span>
              <input type="password" className="ghost-input rounded border border-zinc-700 bg-black/60 px-2 py-1 font-mono" value={token} placeholder="HUB_API_TOKEN" onChange={(e) => { setToken(e.target.value); try { localStorage.setItem(TOKEN_KEY, e.target.value) } catch { /* ignore */ } }} />
            </label>
            {s ? (
              <div className="space-y-0.5 font-mono text-[10px] text-zinc-500">
                {Object.entries(s.config.keys).map(([k, v]) => (
                  <div key={k}>{k}: {v ? "set" : "not set"}</div>
                ))}
              </div>
            ) : null}
            <button type="button" className="ghost-btn !py-0.5 text-rose-300" onClick={() => { if (window.confirm("Wipe the companion's encrypted memory?")) void op({ action: "forget" }) }}>Forget memory</button>
          </div>
        )}
      </aside>
    </div>
  )
}
