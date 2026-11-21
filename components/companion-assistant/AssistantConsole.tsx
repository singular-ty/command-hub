"use client"

/**
 * Companion Assistant console — chat, command console, browser voice, Learn Mode.
 * Mic, spoken replies and Learn Mode all start OFF. Numbers in the Learn Mode panel are
 * shown only when the server computed them (status "ok"); otherwise the panel says what
 * data is still needed.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { Brain, Mic, MicOff, Send, Terminal, Trash2, Volume2, VolumeX, MessageSquare, ShieldAlert } from "lucide-react"
import { loadToken, saveToken } from "@/components/companion/client"
import { useSpeechRecognition } from "@/lib/voice/useSpeechRecognition"

type Channel = "chat" | "console" | "voice"
type Consent = { learn: boolean; voice: boolean; storeText: boolean; updatedAt: number | null }
type Insufficient = { status: "insufficient_data"; have: Record<string, number>; need: Record<string, number> }
type Prediction = {
  events: number
  rhythm: Insufficient | { status: "ok"; bins: number; dailyShare: number; weeklyShare: number | null; peaks: Array<{ periodHours: number; share: number }> }
  daily: Insufficient | { status: "ok"; histogram: number[]; peakHour: number; nextLikelyHour: number; topHours: number[]; dailyAmplitude: number }
  sequence:
    | Insufficient
    | {
        status: "ok"
        keys: number
        next: { order: number; support: number; predictions: Array<{ key: string; p: number; count: number }> }
        evaluation: { evaluated: number; top1Accuracy: number; top3Accuracy: number; baselineTop1Accuracy: number }
      }
}
type Line = { id: number; who: "you" | "assistant"; channel: Channel; text: string; meta?: string; ok?: boolean }

const USER_KEY = "companion-assistant-user"
const pct = (x: number) => `${(x * 100).toFixed(1)}%`

export function AssistantConsole() {
  const [token, setToken] = useState("")
  const [userId, setUserId] = useState("operator")
  const [mode, setMode] = useState<"chat" | "console">("chat")
  const [text, setText] = useState("")
  const [commanderToken, setCommanderToken] = useState("")
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [consent, setConsent] = useState<Consent | null>(null)
  const [storage, setStorage] = useState<{ exists: boolean; events: number; bytes: number } | null>(null)
  const [knowledge, setKnowledge] = useState<Record<string, number> | null>(null)
  const [prediction, setPrediction] = useState<Prediction | null>(null)
  const [speakReplies, setSpeakReplies] = useState(false)
  const nextId = useRef(1)

  useEffect(() => {
    setToken(loadToken())
    try {
      setUserId(localStorage.getItem(USER_KEY) || "operator")
    } catch {
      /* ignore */
    }
  }, [])

  const headers = useCallback(
    () => ({
      "content-type": "application/json",
      "x-companion-user": userId,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    }),
    [token, userId],
  )

  const loadStatus = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch("/api/companion/assistant", { headers: headers(), cache: "no-store" })
      const d = await r.json()
      if (!r.ok || d.ok === false) throw new Error(d.error || `http ${r.status}`)
      setConsent(d.consent)
      setStorage(d.storage)
      setKnowledge(d.knowledge?.counts ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [headers])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const speak = useCallback(
    (s: string) => {
      if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(s.slice(0, 600)))
    },
    [speakReplies],
  )

  const send = useCallback(
    async (raw: string, channel: Channel) => {
      const msg = raw.trim()
      if (!msg) return
      setBusy(true)
      setError(null)
      setLines((l) => [...l, { id: nextId.current++, who: "you", channel, text: msg }])
      try {
        const r = await fetch("/api/companion/assistant", {
          method: "POST",
          headers: headers(),
          body: JSON.stringify({
            action: "message",
            text: msg,
            channel,
            commanderToken: commanderToken || undefined,
            privacy: "local-only",
            tzOffsetMinutes: new Date().getTimezoneOffset(),
          }),
        })
        const d = await r.json()
        if (r.status === 401 || r.status === 403) throw new Error(d.detail || d.error || "unauthorized")
        const meta = [
          d.intent,
          d.nex?.model ? `model ${d.nex.model}` : null,
          d.tool ? `NEX tool ${d.tool.name} · ${d.tool.status}` : null,
          d.recorded?.recorded ? "recorded (Learn Mode)" : "not recorded",
        ]
          .filter(Boolean)
          .join(" · ")
        const sources = Array.isArray(d.sources) && d.sources.length ? `\nsources: ${d.sources.map((s: { source: string }) => s.source).join(", ")}` : ""
        setLines((l) => [...l, { id: nextId.current++, who: "assistant", channel, text: String(d.reply ?? d.error ?? ""), meta: meta + sources, ok: d.ok }])
        if (d.consent) setConsent(d.consent)
        if (d.prediction) setPrediction(d.prediction)
        speak(String(d.reply ?? ""))
        if (d.intent === "learn") void loadStatus()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    },
    [commanderToken, headers, loadStatus, speak],
  )

  const rec = useSpeechRecognition({ continuous: false, interimResults: true, onFinal: (t) => void send(t, "voice") })

  async function updateConsent(patch: Partial<Consent>) {
    const r = await fetch("/api/companion/assistant", { method: "POST", headers: headers(), body: JSON.stringify({ action: "consent", ...patch }) })
    const d = await r.json()
    if (d.consent) setConsent(d.consent)
    void loadStatus()
  }

  async function runPredict() {
    const r = await fetch("/api/companion/assistant", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "predict", tzOffsetMinutes: new Date().getTimezoneOffset() }),
    })
    const d = await r.json()
    if (d.prediction) setPrediction(d.prediction)
  }

  async function forget() {
    if (!window.confirm("Delete your Learn Mode profile and consent from this box?")) return
    await fetch("/api/companion/assistant", { method: "POST", headers: headers(), body: JSON.stringify({ action: "forget" }) })
    setPrediction(null)
    void loadStatus()
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="uppercase tracking-wider text-zinc-500">Hub token</span>
            <input
              type="password"
              className="w-48 rounded border border-zinc-700 bg-black/60 px-2 py-1 font-mono"
              value={token}
              onChange={(e) => {
                setToken(e.target.value)
                saveToken(e.target.value)
              }}
              placeholder="HUB_API_TOKEN"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="uppercase tracking-wider text-zinc-500">User</span>
            <input
              className="w-32 rounded border border-zinc-700 bg-black/60 px-2 py-1 font-mono"
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value)
                try {
                  localStorage.setItem(USER_KEY, e.target.value)
                } catch {
                  /* ignore */
                }
              }}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="flex items-center gap-1 uppercase tracking-wider text-zinc-500">
              <ShieldAlert className="h-3 w-3" /> Commander token (destructive only)
            </span>
            <input
              type="password"
              className="w-56 rounded border border-zinc-700 bg-black/60 px-2 py-1 font-mono"
              value={commanderToken}
              onChange={(e) => setCommanderToken(e.target.value)}
              placeholder="not stored"
            />
          </label>
          <button className="ghost-btn" onClick={() => void loadStatus()}>
            Refresh
          </button>
        </div>

        {error && <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</div>}

        <div className="flex gap-2 text-xs">
          <button className={`ghost-btn inline-flex items-center gap-1 ${mode === "chat" ? "border-cyan-400" : ""}`} onClick={() => setMode("chat")}>
            <MessageSquare className="h-3.5 w-3.5" /> Chat
          </button>
          <button className={`ghost-btn inline-flex items-center gap-1 ${mode === "console" ? "border-cyan-400" : ""}`} onClick={() => setMode("console")}>
            <Terminal className="h-3.5 w-3.5" /> Console
          </button>
          <button
            className="ghost-btn inline-flex items-center gap-1"
            disabled={!rec.supported}
            onClick={() => (rec.listening ? rec.stop() : rec.start())}
            title={rec.supported ? "Browser speech recognition (off until you press it)" : "SpeechRecognition not available in this browser"}
          >
            {rec.listening ? <Mic className="h-3.5 w-3.5 text-red-400" /> : <MicOff className="h-3.5 w-3.5" />}
            {rec.listening ? "Listening…" : "Mic off"}
          </button>
          <button className="ghost-btn inline-flex items-center gap-1" onClick={() => setSpeakReplies((v) => !v)}>
            {speakReplies ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {speakReplies ? "Speaking replies" : "Replies silent"}
          </button>
        </div>
        {rec.interim && <p className="text-xs text-zinc-400">heard: {rec.interim}</p>}
        {rec.error && <p className="text-xs text-amber-300">{rec.error}</p>}

        <div className={`min-h-[320px] space-y-2 rounded border border-zinc-800 bg-black/50 p-3 ${mode === "console" ? "font-mono text-xs" : "text-sm"}`}>
          {lines.length === 0 && (
            <p className="text-zinc-500">
              {mode === "console" ? "Type a command, e.g. health · fabric · adapters · vault <query> · help" : "Ask what a module does, or chat with NEX. Type /help for commands."}
            </p>
          )}
          {lines.map((l) => (
            <div key={l.id} className={l.who === "you" ? "text-zinc-300" : l.ok === false ? "text-amber-200" : "text-zinc-100"}>
              <span className="text-zinc-500">{l.who === "you" ? (mode === "console" ? "$ " : "You: ") : "Assistant: "}</span>
              <span className="whitespace-pre-wrap">{l.text}</span>
              {l.meta && <div className="whitespace-pre-wrap text-[10px] uppercase tracking-wider text-zinc-500">{l.meta}</div>}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            const t = text
            setText("")
            void send(t, mode)
          }}
          className="flex gap-2"
        >
          <input
            className={`flex-1 rounded border border-zinc-700 bg-black/60 px-2 py-2 ${mode === "console" ? "font-mono text-xs" : "text-sm"}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={mode === "console" ? "$ health" : "What is SignalFrame?"}
          />
          <button type="submit" className="ghost-btn inline-flex items-center gap-1" disabled={busy || !text.trim()}>
            <Send className="h-3.5 w-3.5" /> Send
          </button>
        </form>
      </section>

      <aside className="space-y-3">
        <div className="rounded border border-zinc-800 bg-black/40 p-3 text-xs">
          <h3 className="mb-2 flex items-center gap-1 font-semibold uppercase tracking-wider text-zinc-300">
            <Brain className="h-3.5 w-3.5" /> Learn Mode
          </h3>
          <p className="mb-2 text-zinc-400">
            Off by default. When on, this hub stores the timing and type of your requests on this box only (local files you can delete). Voice turns and
            message text need their own switches.
          </p>
          {consent ? (
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={consent.learn} onChange={(e) => void updateConsent({ learn: e.target.checked })} /> I consent to Learn Mode
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" disabled={!consent.learn} checked={consent.voice} onChange={(e) => void updateConsent({ voice: e.target.checked })} /> Include
                voice turns
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" disabled={!consent.learn} checked={consent.storeText} onChange={(e) => void updateConsent({ storeText: e.target.checked })} />{" "}
                Keep message text
              </label>
              <p className="text-zinc-500">
                Stored: {storage?.events ?? 0} event(s), {storage?.bytes ?? 0} bytes
              </p>
              <div className="flex gap-2 pt-1">
                <button className="ghost-btn" onClick={() => void runPredict()}>
                  Run prediction
                </button>
                <button className="ghost-btn inline-flex items-center gap-1 text-red-300" onClick={() => void forget()}>
                  <Trash2 className="h-3 w-3" /> Forget me
                </button>
              </div>
            </div>
          ) : (
            <p className="text-zinc-500">Consent state unavailable (check hub token).</p>
          )}
        </div>

        {prediction && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <h3 className="font-semibold uppercase tracking-wider text-zinc-300">Prediction (measured)</h3>
            <p className="text-zinc-400">From {prediction.events} event(s) on this box.</p>
            {prediction.daily.status === "ok" ? (
              <div>
                <p>
                  Peak hour: {prediction.daily.peakHour.toFixed(2)} · next likely: {prediction.daily.nextLikelyHour}:00 · top: {prediction.daily.topHours.join(", ")}
                </p>
                <div className="mt-1 flex h-10 items-end gap-px">
                  {prediction.daily.histogram.map((c, h) => {
                    const max = Math.max(1, ...(prediction.daily.status === "ok" ? prediction.daily.histogram : [1]))
                    return <div key={h} title={`${h}:00 — ${c}`} className="w-full bg-cyan-500/60" style={{ height: `${(c / max) * 100}%` }} />
                  })}
                </div>
              </div>
            ) : (
              <p className="text-zinc-500">Daily profile needs {prediction.daily.need.events} events (have {prediction.daily.have.events}).</p>
            )}
            {prediction.rhythm.status === "ok" ? (
              <p>
                Fourier over {prediction.rhythm.bins} h: daily-cycle power {pct(prediction.rhythm.dailyShare)}
                {prediction.rhythm.weeklyShare != null ? ` · weekly ${pct(prediction.rhythm.weeklyShare)}` : ""} · peaks{" "}
                {prediction.rhythm.peaks.map((p) => `${p.periodHours} h (${pct(p.share)})`).join(", ")}
              </p>
            ) : (
              <p className="text-zinc-500">
                Spectrum needs {prediction.rhythm.need.events} events over {prediction.rhythm.need.spanHours} h (have {prediction.rhythm.have.events} over{" "}
                {prediction.rhythm.have.spanHours} h).
              </p>
            )}
            {prediction.sequence.status === "ok" ? (
              <div>
                <p>Likely next request:</p>
                <ul className="list-inside list-disc">
                  {prediction.sequence.next.predictions.map((p) => (
                    <li key={p.key}>
                      {p.key} — {pct(p.p)} (n={p.count})
                    </li>
                  ))}
                </ul>
                <p className="text-zinc-400">
                  Measured accuracy: top-1 {pct(prediction.sequence.evaluation.top1Accuracy)}, top-3 {pct(prediction.sequence.evaluation.top3Accuracy)} vs baseline{" "}
                  {pct(prediction.sequence.evaluation.baselineTop1Accuracy)} over {prediction.sequence.evaluation.evaluated} steps
                </p>
              </div>
            ) : (
              <p className="text-zinc-500">
                Next-request model needs {prediction.sequence.need.keys} requests (have {prediction.sequence.have.keys}).
              </p>
            )}
          </div>
        )}

        {knowledge && (
          <div className="rounded border border-zinc-800 bg-black/40 p-3 text-[11px] text-zinc-400">
            Explains modules from: {knowledge.module} module manifests · {knowledge["registry-module"]} signed registry entries · {knowledge["route-status"]} audited
            routes · {knowledge.system} registry systems · {knowledge.doc} docs
          </div>
        )}
      </aside>
    </div>
  )
}
