"use client"

/**
 * /companion — chat with the hub's local AI (Companion AI twin).
 *
 * Real backend only: POST /api/companion/ai {action:"message", stream:true} streams tokens from the local Ollama model
 * through the Harmonic Resonance gateway (SIGIL2VEC glyphs, encrypted spiral memory, anti-drift). The final
 * gateway-checked reply replaces the streamed draft. Threads are stored encrypted on the hub
 * (local-data/companion/threads.enc). Health = a live Ollama /api/tags round trip, polled every 20 s.
 */
import "./companion.css"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CodeIcon, CopyIcon, EditIcon, MicIcon, MicOffIcon, PanelRightIcon, PlusIcon, RefreshIcon, SendIcon, StopIcon, TrashIcon } from "@/components/ui/icons"
import { useSpeechRecognition } from "@/lib/voice/useSpeechRecognition"
import { Markdown, visibleReply } from "./markdown"
import { Orb, type OrbState } from "./Orb"
import { parseNdjsonChunk } from "./ndjson"
import { CompanionOps, type OpsPanel } from "./CompanionOps"
import type { Action, Health, SigilState, Status, ThreadMessage, ThreadSummary } from "./types"
import { HarmonicSigil, sigilMarker } from "./HarmonicSigil"

const AUTH_STORAGE_ID = "hub-api-token"
const PREF_KEY = "companion-ai-prefs"
/** Shown so the operator knows what is NOT wired yet (honest labels). */
export const PLANNED_CAPS = [
  { id: "sqlite.write", label: "SQLite data editing", status: "PLANNED" },
  { id: "qlora", label: "QLoRA fine-tune on your corpus", status: "PLANNED" },
]
const SUGGESTIONS = ["What can you see in the hub right now?", "Explain how the Harmonic gateway shapes your answers.", "Ask me three questions so you understand how I work.", "Review lib/companion-ai/stream.ts and suggest one improvement."]

type Draft = { text: string; attempt: number; phase: string | null; model: string | null; streaming: boolean }

function fmtTime(t: number) {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" })
}

export function CompanionChat() {
  const [status, setStatus] = useState<Status | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<ThreadMessage[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState<string>("")
  const [memory, setMemory] = useState(true)
  const [devMode, setDevMode] = useState(false)
  const [showOps, setShowOps] = useState(false)
  const [panel, setPanel] = useState<OpsPanel>("permissions")
  const [note, setNote] = useState("")
  const [token, setTokenState] = useState("")
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [sigil, setSigil] = useState<SigilState | null>(null)
  const [marking, setMarking] = useState(false)
  const [markNote, setMarkNote] = useState("")
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const voiceRef = useRef<{ rms: number; pitchHz: number } | null>(null)

  useEffect(() => {
    try {
      setTokenState(localStorage.getItem(AUTH_STORAGE_ID) || "")
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}") as { pick?: string; memory?: boolean; devMode?: boolean; activeId?: string }
      if (p.pick) setPick(p.pick)
      if (typeof p.memory === "boolean") setMemory(p.memory)
      if (typeof p.devMode === "boolean") setDevMode(p.devMode)
      if (p.activeId) setActiveId(p.activeId)
    } catch {
      /* ignore */
    }
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ pick, memory, devMode, activeId }))
    } catch {
      /* ignore */
    }
  }, [pick, memory, devMode, activeId])
  const setToken = (t: string) => {
    setTokenState(t)
    try {
      localStorage.setItem(AUTH_STORAGE_ID, t)
    } catch {
      /* ignore */
    }
  }
  const hdr = useCallback((): Record<string, string> => ({ "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }), [token])

  const post = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/companion/ai", { method: "POST", headers: hdr(), body: JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    if (r.status === 401 || r.status === 403) throw new Error("Not authorized — open http://127.0.0.1:3100/companion on the hub machine, or add the hub token in Ops → settings.")
    return d
  }, [hdr])

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch("/api/companion/ai", { headers: hdr(), cache: "no-store" })
      const d = await r.json()
      if (!r.ok || d.ok === false) throw new Error(d.detail || d.error || `HTTP ${r.status}`)
      setStatus(d)
      setThreads(d.threads ?? [])
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [hdr])
  const loadSigil = useCallback(async () => {
    try {
      const r = await fetch("/api/companion/sigil", { headers: hdr(), cache: "no-store" })
      const d = await r.json()
      if (r.ok && d.ok) setSigil((cur) => d.latest ?? cur)
      else if (d.error) setMarkNote(`anchor store: ${d.error}`)
    } catch {
      /* status error shown elsewhere */
    }
  }, [hdr])
  const markStar = useCallback(async () => {
    setMarking(true)
    setMarkNote("")
    try {
      const r = await fetch("/api/companion/sigil", { method: "POST", headers: hdr(), body: JSON.stringify({ action: "mark" }) })
      const d = await r.json().catch(() => ({}))
      setMarkNote(d.ok ? `Star marked: ${d.anchor.name} · ${d.total} in constellation` : `Not marked: ${d.detail ?? d.error ?? `HTTP ${r.status}`}`)
    } catch (e) {
      setMarkNote(`Not marked: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setMarking(false)
    }
  }, [hdr])
  const loadHealth = useCallback(async () => {
    try {
      const r = await fetch("/api/companion/ai?health=1", { headers: hdr(), cache: "no-store" })
      const d = await r.json()
      if (r.ok) setHealth(d)
    } catch {
      setHealth((h) => (h ? { ...h, ollama: { ...h.ollama, up: false, error: "hub unreachable" } } : h))
    }
  }, [hdr])
  const loadThreads = useCallback(async () => {
    try {
      const d = await post({ action: "threads" })
      if (d.ok) setThreads(d.threads)
    } catch {
      /* status error shown elsewhere */
    }
  }, [post])

  useEffect(() => {
    void loadStatus()
    void loadHealth()
    void loadSigil()
    const t = setInterval(() => void loadHealth(), 20_000)
    return () => clearInterval(t)
  }, [loadStatus, loadHealth, loadSigil])

  // open the remembered/active thread
  useEffect(() => {
    if (!activeId) {
      setMsgs([])
      return
    }
    if (busy) return
    let live = true
    post({ action: "thread_get", id: activeId })
      .then((d) => {
        if (!live) return
        if (d.ok) setMsgs(d.thread.messages)
        else setActiveId(null)
      })
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, draft?.text])

  // model picker: installed Ollama models (real /api/tags) + GB-80 ladder + cloud providers with keys
  const installed = useMemo(() => (health?.ollama.models ?? []).filter((m) => !/embed/i.test(m.name)), [health])
  const defaultPick = status?.models.chat.model && installed.some((m) => m.name === status.models.chat.model) ? `ollama::${status.models.chat.model}` : installed[0] ? `ollama::${installed[0].name}` : ""
  const effectivePick = pick && (pick.startsWith("ollama::") ? installed.some((m) => `ollama::${m.name}` === pick) : pick.startsWith("hermes::") ? Boolean(health?.hermes?.reachable) : true) ? pick : defaultPick
  const [pickProvider, pickModel] = effectivePick ? [effectivePick.split("::")[0], effectivePick.split("::")[1] || undefined] : ["ollama", undefined]
  const online = Boolean(health?.ollama.up)
  const orb: OrbState = !health ? "idle" : pickProvider === "ollama" && !online ? "offline" : draft ? (draft.text ? "speaking" : "thinking") : "idle"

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
    }
  }

  const send = useCallback(
    async (raw: string, opts: { regenerate?: boolean; channel?: "chat" | "voice" } = {}) => {
      const t = raw.trim()
      if (busy || (!t && !opts.regenerate)) return
      setBusy(true)
      setErr(null)
      if (!opts.regenerate) {
        setText("")
        setMsgs((m) => [...m, { id: `local-${Date.now()}`, role: "user", text: t, at: Date.now() }])
      } else {
        setMsgs((m) => {
          let i = m.length - 1
          while (i >= 0 && m[i].role !== "user") i--
          return m.slice(0, i + 1)
        })
      }
      setDraft({ text: "", attempt: 0, phase: null, model: pickModel ?? null, streaming: true })
      const ac = new AbortController()
      abortRef.current = ac
      let final: ThreadMessage | null = null
      let partial = ""
      try {
        const r = await fetch("/api/companion/ai", {
          method: "POST",
          headers: hdr(),
          signal: ac.signal,
          body: JSON.stringify({ action: "message", stream: true, text: t, regenerate: opts.regenerate === true, threadId: activeId, provider: pickProvider, model: pickModel, memory, devMode, channel: opts.channel ?? "chat", voice: opts.channel === "voice" ? voiceRef.current : null }),
        })
        if (r.status === 401 || r.status === 403) throw new Error("Not authorized — open http://127.0.0.1:3100/companion on the hub machine, or add the hub token in Ops → settings.")
        if (!r.ok || !r.body) {
          const d = await r.json().catch(() => ({}))
          throw new Error(d.detail || d.error || `HTTP ${r.status}`)
        }
        const reader = r.body.getReader()
        const dec = new TextDecoder()
        let buf = ""
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          const p = parseNdjsonChunk(buf)
          buf = p.rest
          for (const e of p.events) {
            if (e.type === "thread" && typeof e.threadId === "string") setActiveId(e.threadId)
            else if (e.type === "meta") setDraft((d) => (d ? { ...d, model: String(e.model ?? d.model) } : d))
            else if (e.type === "attempt") {
              partial = ""
              setDraft((d) => (d ? { ...d, text: "", attempt: Number(e.n), phase: Number(e.n) > 1 ? (d.phase === "tool step" ? "tool step" : "return-to-self retry") : null } : d))
            } else if (e.type === "phase") setDraft((d) => (d ? { ...d, phase: "tool step" } : d))
            else if (e.type === "token") {
              partial += String(e.text ?? "")
              const snap = partial
              setDraft((d) => (d ? { ...d, text: snap } : d))
            } else if (e.type === "done") {
              const res = e.result as { ok: boolean; reply: string; error?: string; model: string | null; lane: string; knowledge: Array<{ source: string }>; recall: unknown[]; tone: { label: string }; glyphsOut: Array<{ logoform: string }>; latencyMs: number; stream: { tokPerSec: number | null } | null; actions: Action[]; memory: { used: boolean } }
              final = {
                id: String(e.messageId ?? `local-a-${Date.now()}`),
                role: "assistant",
                text: res.ok ? res.reply : res.reply || `Model error: ${res.error ?? "unknown"}`,
                at: Date.now(),
                ok: res.ok || (Boolean(e.stopped) && Boolean(res.reply)),
                meta: { model: res.model, lane: res.lane, provider: pickProvider, memory: res.memory?.used, knowledge: res.knowledge.map((k) => k.source), recall: res.recall.length, tone: res.tone?.label, glyphs: res.glyphsOut.map((g) => g.logoform).slice(0, 8), latencyMs: res.latencyMs, tokPerSec: res.stream?.tokPerSec ?? null, actions: res.actions.map((a) => ({ id: a.id, tool: a.tool, status: a.status, reason: a.reason })), stopped: Boolean(e.stopped), error: res.error },
              }
              const sg = (e.result as { sigil?: SigilState | null }).sigil
              if (sg) setSigil(sg)
              relayControls(res.actions ?? [])
              if (res.actions?.some((a) => a.status === "pending")) {
                setShowOps(true)
                setPanel("approvals")
              }
            } else if (e.type === "error") throw new Error(String(e.error))
          }
        }
      } catch (e) {
        const aborted = (e as Error)?.name === "AbortError"
        final = aborted
          ? { id: `local-stop-${Date.now()}`, role: "assistant", text: partial || "(stopped before the first token)", at: Date.now(), ok: Boolean(partial), meta: { stopped: true } }
          : { id: `local-err-${Date.now()}`, role: "assistant", text: `Error: ${e instanceof Error ? e.message : String(e)}`, at: Date.now(), ok: false }
      } finally {
        const f = final as ThreadMessage | null
        if (f) setMsgs((m) => [...m, f])
        setDraft(null)
        setBusy(false)
        abortRef.current = null
        void loadThreads()
        void loadStatus()
        inputRef.current?.focus()
      }
    },
    [busy, hdr, activeId, pickProvider, pickModel, memory, devMode, loadThreads, loadStatus],
  )
  const stop = () => abortRef.current?.abort()

  // voice: browser speech-to-text + measured mic energy/pitch (WebAudio) as tone signals
  const audioRef = useRef<{ ctx: AudioContext; stream: MediaStream; raf: number } | null>(null)
  const startMeter = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const ctx = new AudioContext()
      const an = ctx.createAnalyser()
      an.fftSize = 2048
      ctx.createMediaStreamSource(stream).connect(an)
      const b = new Float32Array(an.fftSize)
      let n = 0, rmsSum = 0
      const tick = () => {
        an.getFloatTimeDomainData(b)
        let s = 0
        for (const v of b) s += v * v
        const rms = Math.sqrt(s / b.length)
        if (rms > 0.01) { rmsSum += rms; n++ }
        voiceRef.current = n ? { rms: rmsSum / n, pitchHz: 0 } : null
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
  const rec = useSpeechRecognition({ continuous: false, interimResults: true, onFinal: (t: string) => { stopMeter(); void send(t, { channel: "voice" }) } })

  const op = useCallback(
    async (body: Record<string, unknown>) => {
      if (!token) {
        setNote("Operator actions need the hub token — add it under settings.")
        setPanel("settings")
        return null
      }
      const d = await post(body).catch((e) => ({ ok: false, error: String(e) }))
      setNote(d.ok === false ? `Refused: ${d.error}` : "")
      void loadStatus()
      return d
    },
    [post, loadStatus, token],
  )
  const decideAction = async (id: string, approve: boolean) => {
    const d = (await op({ action: "decide", id, approve })) as { followUp?: { reply?: string; ok?: boolean }; action?: Action } | null
    if (d?.followUp?.reply) setMsgs((m) => [...m, { id: `local-f-${Date.now()}`, role: "assistant", text: d.followUp!.reply!, at: Date.now(), ok: d.followUp!.ok, meta: { after: `${approve ? "approval" : "denial"} of ${d.action?.tool}` } }])
    if (d?.action) relayControls([d.action])
  }

  const newChat = () => {
    if (busy) return
    setActiveId(null)
    setMsgs([])
    inputRef.current?.focus()
  }
  const removeThread = async (id: string) => {
    if (!window.confirm("Delete this conversation? (Its turns already learned into spiral memory stay there; use Ops → settings → Forget memory to wipe that.)")) return
    await post({ action: "thread_delete", id }).catch(() => {})
    if (id === activeId) newChat()
    void loadThreads()
  }
  const doRename = async (id: string) => {
    if (renameText.trim()) await post({ action: "thread_rename", id, title: renameText }).catch(() => {})
    setRenaming(null)
    void loadThreads()
  }

  const s = status
  const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant")
  const caps = s ? Object.entries(s.capabilities) : []
  const chip = (mode: string) => (mode === "auto" ? "ghost-chip border-emerald-500/40 text-emerald-300" : mode === "ask" ? "ghost-chip warn" : "ghost-chip")
  return (
    <div className={`cai grid h-full min-h-0 grid-cols-1 gap-3 ${showOps ? "min-[1100px]:grid-cols-[248px_minmax(0,1fr)_360px]" : "min-[1100px]:grid-cols-[248px_minmax(0,1fr)]"}`}>
      <aside className="ghost-glass ghost-brackets flex max-h-[240px] min-h-0 flex-col overflow-hidden rounded-sm min-[1100px]:max-h-none" data-testid="thread-rail">
        <div className="ghost-titlebar flex h-9 shrink-0 items-center justify-between px-3">
          <span className="ghost-label">Conversations</span>
          <button type="button" className="ghost-btn" onClick={newChat} disabled={busy} data-on="true">
            <PlusIcon size={14} /> New
          </button>
        </div>
        <div className="ghost-scroll min-h-0 flex-1 space-y-px overflow-y-auto p-1.5" data-testid="thread-list">
          {threads.length === 0 ? <div className="px-2 py-3 font-mono text-[11px] text-[color:var(--ghost-faint)]">No conversations yet. They are stored encrypted on this hub.</div> : null}
          {threads.map((t) =>
            renaming === t.id ? (
              <form key={t.id} onSubmit={(e) => { e.preventDefault(); void doRename(t.id) }} className="px-1 py-1">
                <input autoFocus className="ghost-input" value={renameText} onChange={(e) => setRenameText(e.target.value)} onBlur={() => void doRename(t.id)} onKeyDown={(e) => { if (e.key === "Escape") setRenaming(null) }} aria-label="Conversation title" />
              </form>
            ) : (
              <div
                key={t.id}
                className={`group flex items-center gap-1 rounded-sm border px-2 py-1.5 text-xs transition-colors ${t.id === activeId ? "border-[color:var(--ghost-line-strong)] bg-[color:var(--ghost-accent-soft)] text-[color:var(--ghost-ink)]" : "border-transparent text-[color:var(--ghost-dim)] hover:bg-[color:var(--ghost-accent-soft)] hover:text-[color:var(--ghost-ink)]"}`}
              >
                <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => !busy && setActiveId(t.id)} title={t.preview}>
                  {t.title}
                  <span className="ml-1.5 font-mono text-[10px] text-[color:var(--ghost-faint)]">{fmtTime(t.updatedAt)}</span>
                </button>
                <button type="button" aria-label="Rename" className="ghost-icon-btn opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => { setRenaming(t.id); setRenameText(t.title) }}><EditIcon size={14} /></button>
                <button type="button" aria-label="Delete" className="ghost-icon-btn danger opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => void removeThread(t.id)}><TrashIcon size={14} /></button>
              </div>
            ),
          )}
        </div>
        <div className="shrink-0 space-y-1 border-t border-[color:var(--ghost-line)] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[color:var(--ghost-faint)]" data-testid="rail-status">
          <div className="flex justify-between gap-2"><span>memory</span><span className="truncate text-[color:var(--ghost-dim)]">{s ? `${String(s.growth.glyphMemories)} glyphs · AES-256-GCM` : "…"}</span></div>
          <div className="flex justify-between gap-2"><span>knowledge</span><span className="truncate text-[color:var(--ghost-dim)]">{s ? `${s.knowledge.chunks} chunks · BM25` : "…"}</span></div>
          <div className="flex justify-between gap-2"><span>auth</span><span className="truncate text-[color:var(--ghost-dim)]">{s?.auth ?? "…"}</span></div>
        </div>
      </aside>

      <section className="ghost-glass ghost-brackets flex min-h-0 flex-col overflow-hidden rounded-sm" data-testid="chat-panel">
        <header className="ghost-titlebar flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
          <HarmonicSigil s={sigil} onMark={() => void markStar()} marking={marking} markNote={markNote} />
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <div className="hub-wireframe-title truncate">{s?.config.name ?? "Companion"}</div>
              <span className="truncate font-mono text-[10px] text-[color:var(--ghost-dim)]" data-testid="sigil-marker" data-activity={orb} title="computed state (simulated, not felt) · C³-L lane · 7×7 lattice cell · lane drift">{sigilMarker(sigil)}{orb !== "idle" ? ` · ${orb}` : ""}</span>
              {(sigil?.glyphsOut ?? []).slice(0, 4).map((g, i) => <span key={i} className="ghost-chip font-mono !py-0 !text-[10px]" title="glyph marking its place on the drift plane">{g}</span>)}
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-[color:var(--ghost-dim)]" data-testid="model-health">
              <span className={`inline-block h-2 w-2 rounded-full ${health ? (online ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.45)]" : "bg-[color:var(--ghost-danger)]") : "bg-[color:var(--ghost-faint)]"}`} />
              {!health ? "checking local model…" : online ? `Ollama online · ${health.ollama.latencyMs} ms · ${installed.length} models` : `Ollama offline — ${health.ollama.error ?? "unreachable"}`}
            </div>
          </div>
          <div className="flex-1" />
          <span className="ghost-chip" title="Hub auth for this session" data-testid="auth-indicator">auth: {s?.auth ?? "…"}</span>
          <select className="ghost-input !w-auto max-w-[300px] font-mono" aria-label="Model" value={effectivePick} onChange={(e) => { if (e.target.value === "__models") { setShowOps(true); setPanel("models"); return } setPick(e.target.value) }} disabled={busy}>
            {installed.length ? (
              <optgroup label="Local · Ollama (installed)">
                {installed.map((m) => (
                  <option key={m.name} value={`ollama::${m.name}`}>{m.name === status?.models.chat.model ? "default · " : m.name === "huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M" ? "fast/coder · " : ""}{m.name}{m.params ? ` · ${m.params}` : ""}{m.sizeGB ? ` · ${m.sizeGB} GB` : ""}</option>
                ))}
              </optgroup>
            ) : (
              <option value="">no local models reachable</option>
            )}
            {health?.hermes?.reachable ? (
              <optgroup label="Hermes Agent · OpenAI-compatible (tools PARTIAL)">
                {(health.hermes.models.length ? health.hermes.models : ["hermes-agent"]).map((m) => <option key={m} value={`hermes::${m}`}>Hermes Agent · {m} (no streaming)</option>)}
              </optgroup>
            ) : null}
            <option value="__models" disabled={false}>+ not pulled / all models… (Ops → models)</option>
            {health?.ladder ? (
              <optgroup label="GB-80 overflow ladder (spend-gated)">
                <option value="ladder::">ladder · first up: {health.ladder.firstUp ?? "none"}</option>
              </optgroup>
            ) : null}
            {(health?.cloud ?? []).some((c) => c.keyPresent) ? (
              <optgroup label="Cloud via Harmonic gateway (key set)">
                {health!.cloud.filter((c) => c.keyPresent).map((c) => <option key={c.id} value={`${c.id}::`}>{c.id} (no streaming)</option>)}
              </optgroup>
            ) : null}
          </select>
          <button type="button" className="ghost-btn" data-on={memory} aria-pressed={memory} onClick={() => setMemory((v) => !v)} title="Harmonic brain context: spiral-memory recall + remembering this turn (encrypted). Off = stateless turn.">
            Memory {memory ? "on" : "off"}
          </button>
          <button type="button" className="ghost-btn" data-on={devMode} aria-pressed={devMode} onClick={() => setDevMode((v) => !v)} title="Route to the coder model with the dev tools catalog">
            <CodeIcon size={14} /> Dev
          </button>
          <button type="button" className="ghost-btn" data-on={showOps} onClick={() => setShowOps((v) => !v)} aria-pressed={showOps} data-testid="ops-toggle">
            <PanelRightIcon size={14} /> Ops{s?.pending.length ? ` (${s.pending.length})` : ""}
          </button>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[color:var(--ghost-line)] px-3 py-1.5" data-testid="capability-strip">
          <span className="ghost-label mr-1">tools</span>
          {s?.pending.length ? (
            <button type="button" className="ghost-chip warn" onClick={() => { setShowOps(true); setPanel("approvals") }} data-testid="approvals-indicator">{s.pending.length} awaiting approval</button>
          ) : null}
          {caps.map(([cap, c]) => {
            const mode = s!.grants[cap]?.mode ?? "off"
            return (
              <button key={cap} type="button" className={chip(mode)} title={`${c.label} — ${mode.toUpperCase()}${c.destructive ? " (destructive: ask only)" : ""}. Change in Ops → permissions.`} onClick={() => { setShowOps(true); setPanel("permissions") }}>
                {cap}:{mode}
              </button>
            )
          })}
          {PLANNED_CAPS.map((p) => (
            <span key={p.id} className="ghost-chip border-dashed text-[color:var(--ghost-faint)]" title={`${p.label} — not wired yet`}>{p.id}: {p.status}</span>
          ))}
        </div>

        <div ref={scrollRef} className="ghost-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4" data-testid="transcript">
          {msgs.length === 0 && !draft ? (
            <div className="mx-auto mt-[6vh] max-w-2xl text-center">
              <div className="mb-4 flex justify-center"><Orb state={orb} size={56} /></div>
              <div className="font-mono text-sm font-bold uppercase tracking-widest text-[color:var(--ghost-ink)]">Local AI twin standing by</div>
              <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--ghost-dim)]">Runs on this machine&apos;s GPU through the Harmonic Resonance brain. Remembers in encrypted spiral memory, asks you questions to learn, and acts in the hub only through the tools you grant.</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((q) => <button key={q} type="button" className="ghost-btn !normal-case !tracking-normal !text-[11px]" onClick={() => void send(q)} disabled={busy}>{q}</button>)}
              </div>
            </div>
          ) : null}
          <div className="mx-auto max-w-[920px] space-y-3">
            {msgs.map((m) => {
              const v = m.role === "assistant" ? visibleReply(m.text).text : m.text
              const meta = (m.meta ?? {}) as Record<string, unknown>
              const isUser = m.role === "user"
              return (
                <article key={m.id} data-role={m.role} className={`cai-msg rounded-sm border ${m.ok === false ? "border-[color:var(--ghost-danger)]/60" : isUser ? "border-[color:var(--ghost-line-strong)] bg-[color:var(--ghost-accent-soft)]" : "border-[color:var(--ghost-line)] bg-black/30"}`}>
                  <div className="flex items-center gap-2 border-b border-[color:var(--ghost-line)] px-3 py-1.5">
                    <span className="ghost-label !text-[color:var(--ghost-dim)]">{isUser ? "operator" : "companion"}</span>
                    <span className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{fmtTime(m.at)}</span>
                    {!isUser && meta.model ? <span className="truncate font-mono text-[10px] text-[color:var(--ghost-faint)]">{String(meta.model)}</span> : null}
                    <div className="flex-1" />
                    {!isUser ? (
                      <>
                        <button type="button" className="ghost-icon-btn" onClick={() => void navigator.clipboard?.writeText(v)} aria-label="Copy reply" title="Copy"><CopyIcon size={14} /></button>
                        {m.id === lastAssistant?.id && activeId && !busy ? <button type="button" className="ghost-icon-btn" onClick={() => void send("", { regenerate: true })} aria-label="Regenerate" title="Regenerate"><RefreshIcon size={14} /></button> : null}
                      </>
                    ) : null}
                  </div>
                  <div className="px-3 py-2.5 text-sm leading-relaxed text-[color:var(--ghost-ink)]">
                    {m.role === "assistant" ? <Markdown text={v} /> : <div className="whitespace-pre-wrap">{v}</div>}
                  </div>
                  {m.role === "assistant" ? (
                    <div className="cai-meta flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[color:var(--ghost-line)] px-3 py-1.5 font-mono text-[10px] text-[color:var(--ghost-faint)]">
                      {meta.tokPerSec ? <span>{String(meta.tokPerSec)} tok/s</span> : null}
                      {meta.latencyMs ? <span>{(Number(meta.latencyMs) / 1000).toFixed(1)} s</span> : null}
                      {meta.memory === false ? <span>memory off</span> : meta.recall ? <span>{String(meta.recall)} recalled</span> : null}
                      {Array.isArray(meta.knowledge) && meta.knowledge.length ? <span title={(meta.knowledge as string[]).join("\n")}>{meta.knowledge.length} sources</span> : null}
                      {Array.isArray(meta.glyphs) && meta.glyphs.length ? <span title="SIGIL2VEC glyphs of this reply">{(meta.glyphs as string[]).join(" ")}</span> : null}
                      {Array.isArray(meta.actions) && meta.actions.length ? <span>{(meta.actions as Array<{ tool: string; status: string }>).map((a) => `${a.tool}:${a.status}`).join(", ")}</span> : null}
                      {meta.stopped ? <span>stopped</span> : null}
                      {meta.after ? <span>after {String(meta.after)}</span> : null}
                    </div>
                  ) : null}
                </article>
              )
            })}
            {draft ? (
              <article className="cai-msg rounded-sm border border-[color:var(--ghost-line)] bg-black/30" data-testid="draft" data-role="assistant">
                <div className="flex items-center gap-2 border-b border-[color:var(--ghost-line)] px-3 py-1.5">
                  <Orb state={draft.text ? "speaking" : "thinking"} size={14} />
                  <span className="ghost-label !text-[color:var(--ghost-dim)]">companion</span>
                  {draft.model ? <span className="truncate font-mono text-[10px] text-[color:var(--ghost-faint)]">{draft.model}</span> : null}
                  {draft.phase ? <span className="ghost-chip warn">{draft.phase}</span> : null}
                </div>
                {(() => {
                  const v = visibleReply(draft.text)
                  return (
                    <div className="px-3 py-2.5 text-sm leading-relaxed text-[color:var(--ghost-ink)]">
                      {v.text ? <Markdown text={v.text} /> : null}
                      <div className="mt-1 font-mono text-[10px] text-[color:var(--ghost-faint)]">
                        {!draft.text ? <span>waiting for the first token…</span> : v.thinking ? <span>reasoning…</span> : <span className="cai-caret" />}
                      </div>
                    </div>
                  )
                })()}
              </article>
            ) : null}
          </div>
        </div>

        <div className="shrink-0 border-t border-[color:var(--ghost-line)] p-3" data-testid="composer">
          {err ? <div className="mb-2 rounded-sm border border-[color:var(--ghost-danger)]/60 px-2 py-1 font-mono text-[11px] text-[color:var(--ghost-danger)]" role="alert">{err}</div> : null}
          <textarea
            ref={inputRef}
            className="ghost-input max-h-[220px] min-h-[44px] resize-none !text-sm leading-relaxed"
            rows={Math.min(8, Math.max(2, text.split("\n").length))}
            placeholder={online || pickProvider !== "ollama" ? "Message your companion…  (Enter to send · Shift+Enter for a new line · Esc to stop)" : "Local model offline — check Ollama on the host"}
            value={rec.listening ? text + (rec.interim ? ` ${rec.interim}` : "") : text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(text)
              } else if (e.key === "Escape" && busy) stop()
            }}
            autoFocus
            aria-label="Message"
          />
          <div className="mt-2 flex items-center gap-2">
            {rec.supported ? (
              <button type="button" className="ghost-btn" data-on={rec.listening} onClick={() => { if (rec.listening) { rec.stop(); stopMeter() } else { void startMeter(); rec.start() } }} aria-label={rec.listening ? "Stop dictation" : "Dictate"}>
                {rec.listening ? <MicOffIcon size={14} /> : <MicIcon size={14} />} Voice
              </button>
            ) : null}
            <span className="font-mono text-[10px] uppercase tracking-wider text-[color:var(--ghost-faint)]">{memory ? "spiral memory on" : "stateless turn"} · {devMode ? "dev lane" : "auto lane"}</span>
            <div className="flex-1" />
            {busy ? (
              <button type="button" className="ghost-btn danger" onClick={stop}><StopIcon size={14} /> Stop</button>
            ) : (
              <button type="button" className="ghost-btn" data-on="true" onClick={() => void send(text)} disabled={!text.trim()}><SendIcon size={14} /> Send</button>
            )}
          </div>
        </div>
      </section>

      {showOps ? (
        <div className="ghost-scroll min-h-0 overflow-y-auto">
          <CompanionOps s={s} panel={panel} setPanel={setPanel} note={note} token={token} setToken={setToken} op={op} decideAction={decideAction} busy={busy} setBusy={setBusy} />
        </div>
      ) : null}
    </div>
  )
}
