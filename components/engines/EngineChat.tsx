"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ProviderBadge } from "./ProviderBadge"

const ENGINES = [
  { id: "axios", label: "AXIOS" },
  { id: "heimdall", label: "Heimdall" },
  { id: "ghostlight", label: "OBSIDIAN WARDEN" },
  { id: "echonexus", label: "OMEGA FORGE" },
  { id: "nova_prime", label: "OMEGA SENTINEL" },
  { id: "shadowvox", label: "OBSIDIAN CADENCE" },
  { id: "ob1", label: "OMEGA HELM" },
]

type Msg = { role: "user" | "assistant"; content: string; meta?: string }
type Thread = { id: string; title: string; updatedAt: number; messageCount: number }

const LS_PREFIX = "hub.aichat.v1:"
type LocalState = { conversationId: string | null; msgs: Msg[] }

function readLocal(engine: string): LocalState {
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + engine)
    if (!raw) return { conversationId: null, msgs: [] }
    const j = JSON.parse(raw) as Partial<LocalState>
    return { conversationId: typeof j.conversationId === "string" ? j.conversationId : null, msgs: Array.isArray(j.msgs) ? (j.msgs as Msg[]) : [] }
  } catch {
    return { conversationId: null, msgs: [] }
  }
}

function writeLocal(engine: string, s: LocalState) {
  try {
    window.localStorage.setItem(LS_PREFIX + engine, JSON.stringify({ conversationId: s.conversationId, msgs: s.msgs.slice(-200) }))
  } catch {
    /* quota / private mode: server copy is the source of truth */
  }
}

/**
 * Real persona chat for the hub engines. Calls /api/engines/:id/chat which uses the shared
 * provider core (xAI / OpenAI / Venice / Groq / Ollama). No canned replies.
 *
 * Persistence: every thread lives on the server (hub-data SQLite, /api/ai-chat/conversations) and is
 * reloaded on mount, so a refresh keeps the transcript and the model gets the prior turns. The current
 * thread is also written through to localStorage as a fallback when the server store is unreachable.
 */
export function EngineChat({ engine: fixed, title }: { engine?: string; title?: string }) {
  const [engine, setEngine] = useState(fixed || "axios")
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [convId, setConvId] = useState<string | null>(null)
  const [threads, setThreads] = useState<Thread[]>([])
  const [store, setStore] = useState<"loading" | "server" | "local-only">("loading")
  const [hydrated, setHydrated] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const loadSeq = useRef(0)

  const refreshThreads = useCallback(async (eng: string) => {
    try {
      const r = await fetch(`/api/ai-chat/conversations?engine=${encodeURIComponent(eng)}`)
      const j = await r.json()
      if (!j.ok) return null
      const list = (j.conversations as Thread[]) || []
      setThreads(list)
      return list
    } catch {
      return null
    }
  }, [])

  const loadThread = useCallback(async (id: string) => {
    const r = await fetch(`/api/ai-chat/conversations/${id}`)
    const j = await r.json()
    if (!j.ok) return null
    return (j.messages as { role: "user" | "assistant"; content: string; meta: string | null }[]).map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.meta ? { meta: m.meta } : {}),
    })) as Msg[]
  }, [])

  // Load on mount and whenever the engine changes: local fallback first (instant), then the server copy.
  useEffect(() => {
    const seq = ++loadSeq.current
    setHydrated(false)
    const local = readLocal(engine)
    setMsgs(local.msgs)
    setConvId(local.conversationId)
    ;(async () => {
      const list = await refreshThreads(engine)
      if (seq !== loadSeq.current) return
      if (list === null) {
        setStore("local-only")
        setHydrated(true)
        return
      }
      setStore("server")
      const pick = (local.conversationId && list.find((t) => t.id === local.conversationId)?.id) || list[0]?.id || null
      if (pick) {
        const serverMsgs = await loadThread(pick).catch(() => null)
        if (seq !== loadSeq.current) return
        if (serverMsgs) {
          setConvId(pick)
          setMsgs(serverMsgs)
        }
      } else if (local.msgs.length === 0) {
        setConvId(null)
      }
      // else: local-only transcript from before persistence existed; it is migrated on the next send.
      setHydrated(true)
    })()
  }, [engine, refreshThreads, loadThread])

  // Write-through to localStorage.
  useEffect(() => {
    if (hydrated) writeLocal(engine, { conversationId: convId, msgs })
  }, [engine, convId, msgs, hydrated])

  async function selectThread(id: string) {
    if (!id) {
      setConvId(null)
      setMsgs([])
      return
    }
    const serverMsgs = await loadThread(id).catch(() => null)
    if (serverMsgs) {
      setConvId(id)
      setMsgs(serverMsgs)
    }
  }

  async function ensureThread(history: Msg[]): Promise<string | null> {
    if (convId) return convId
    try {
      const r = await fetch("/api/ai-chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Seed with any local-only history so nothing typed before persistence is lost.
        body: JSON.stringify({ engine, messages: history.slice(-100).map(({ role, content, meta }) => ({ role, content, ...(meta ? { meta } : {}) })) }),
      })
      const j = await r.json()
      if (j.ok && j.conversation?.id) {
        setConvId(j.conversation.id as string)
        return j.conversation.id as string
      }
    } catch {
      /* server store unavailable: continue stateless, local fallback keeps the transcript */
    }
    return null
  }

  async function send() {
    const text = input.trim()
    if (!text || busy) return
    const prior = msgs
    const next: Msg[] = [...msgs, { role: "user", content: text }]
    setMsgs(next)
    setInput("")
    setBusy(true)
    try {
      const cid = await ensureThread(prior)
      const r = await fetch(`/api/engines/${engine}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: (cid ? next.slice(-1) : next).map(({ role, content }) => ({ role, content })),
          ...(cid ? { conversationId: cid } : {}),
        }),
      })
      const j = await r.json()
      setMsgs([
        ...next,
        j.ok
          ? { role: "assistant", content: j.text, meta: `${j.provider} · ${j.model}` }
          : { role: "assistant", content: `⚠ ${j.error || "request failed"}`, meta: "error" },
      ])
      if (cid) void refreshThreads(engine)
    } catch (e) {
      setMsgs([...next, { role: "assistant", content: `⚠ ${(e as Error).message}`, meta: "error" }])
    } finally {
      setBusy(false)
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50)
    }
  }

  return (
    <div className="rounded-md border border-cyan-500/30 bg-black/60 p-3 font-mono text-sm text-gray-200">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-widest text-cyan-300">{title || "Engine chat"}</span>
        {!fixed && (
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value)}
            className="rounded border border-cyan-500/30 bg-black px-2 py-0.5 text-xs text-cyan-200"
            aria-label="Engine"
          >
            {ENGINES.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        )}
        <select
          value={convId || ""}
          onChange={(e) => void selectThread(e.target.value)}
          className="max-w-[16rem] rounded border border-cyan-500/30 bg-black px-2 py-0.5 text-xs text-cyan-200"
          aria-label="Saved threads"
        >
          <option value="">{store === "local-only" ? "New chat (server store offline)" : "New chat"}</option>
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title} · {t.messageCount}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void selectThread("")}
          className="rounded border border-cyan-500/40 px-2 py-0.5 text-[10px] uppercase text-cyan-200 hover:bg-cyan-500/10"
        >
          New
        </button>
        <span className="text-[10px] uppercase text-gray-500" title="Where this transcript is saved">
          {store === "server" ? "saved to hub" : store === "local-only" ? "saved in browser only" : "loading…"}
        </span>
        <ProviderBadge className="ml-auto" />
      </div>
      <div className="max-h-72 min-h-[7rem] space-y-2 overflow-y-auto rounded border border-white/5 bg-black/40 p-2">
        {msgs.length === 0 && <div className="text-xs text-gray-500">Ask {ENGINES.find((e) => e.id === engine)?.label}… (real model call)</div>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-cyan-200" : "text-gray-200"}>
            <span className="text-[10px] uppercase text-gray-500">{m.role === "user" ? "you" : m.meta || "engine"} › </span>
            <span className="whitespace-pre-wrap">{m.content}</span>
          </div>
        ))}
        {busy && <div className="animate-pulse text-xs text-gray-500">thinking…</div>}
        <div ref={endRef} />
      </div>
      <div className="mt-2 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Type a message and press Enter"
          className="flex-1 rounded border border-cyan-500/30 bg-black px-2 py-1 text-sm text-gray-100 outline-none focus:border-cyan-400"
        />
        <button
          type="button"
          onClick={send}
          disabled={busy}
          className="rounded border border-cyan-500/50 px-3 py-1 text-xs uppercase text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </div>
  )
}