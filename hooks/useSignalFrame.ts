"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import type { Frame, Message } from "@/types/signalframe"
import { getTemplateById, createFrameFromTemplate } from "@/lib/frame-templates"
import {
  startWhisperBridge,
  subscribeWhisperBridge,
  publishWhisperBridgeEvent,
  type WhisperBridgeEvent,
} from "@/lib/signalframe/whisper-bridge-client"
import { nowIso, toIsoTimestamp } from "@/lib/signalframe/timestamps"
import { processContent, reconcileFrameDisplay } from "@/lib/signalframe/pipeline"
import { glyphResultContent } from "@/lib/signalframe/glyph-frame"
import { setConsoleSources } from "@/lib/signalframe/console-api"
import { bootPersistence, type PersistenceStatus } from "@/lib/signalframe/persistence/boot"
import { saveSnapshot } from "@/lib/signalframe/persistence/store"
import type { SignalFrameDb } from "@/lib/signalframe/persistence/db"
import { INITIAL_RUNTIME_STATE, stateFromRelay, type RelayEvidence } from "@/lib/signalframe/runtime-state"

/** Debounce for IndexedDB snapshot writes (ms). */
const SAVE_DEBOUNCE_MS = 250

type ApiTeamMsg = {
  id: string
  channel: string
  from: string
  body: string
  createdAt: string
}

function makeMessage(
  content: string,
  sender: Message["sender"],
  type: Message["type"] = "text",
  extra?: Message["metadata"],
): Message {
  // Created source-preserving; reconcileFrameDisplay derives displayContent for the target frame's mode.
  return {
    id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    ...processContent(content, "raw"),
    sender,
    timestamp: nowIso(),
    type,
    metadata: extra,
  }
}

export function useSignalFrame() {
  const [frames, setFramesState] = useState<Frame[]>([])
  /** Every frames update passes through display reconciliation (RAW/FILTERED); rawContent is never touched. */
  const setFrames = useCallback((update: Frame[] | ((prev: Frame[]) => Frame[])) => {
    setFramesState((prev) => reconcileFrameDisplay(typeof update === "function" ? update(prev) : update))
  }, [])
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const dbRef = useRef<SignalFrameDb | null>(null)
  const [persistence, setPersistence] = useState<PersistenceStatus>({ backend: "memory", notice: null, migration: null })
  const bootstrappedRef = useRef(false)
  const framesRef = useRef<Frame[]>([])
  useEffect(() => {
    framesRef.current = frames
  }, [frames])
  // G: window.signalframe.frames.list() / inspect() read the live frame list (metadata only).
  useEffect(() => {
    setConsoleSources({ frames: () => framesRef.current })
  }, [])

  // ADD-ONLY: multi-tab BroadcastChannel + SSE — remote whispers appear in active/default frame
  useEffect(() => {
    if (!hydrated) return
    startWhisperBridge({ sse: true, channel: "whisper" })
    const unsub = subscribeWhisperBridge((ev: WhisperBridgeEvent) => {
      if (ev.source === "local") return
      const content =
        ev.body && ev.body.trim()
          ? ev.body
          : `**Peer whisper** · id \`${ev.id.slice(0, 8)}\` · from \`${ev.from}\` · via ${ev.source}`
      const peerMsg = makeMessage(
        content,
        ev.from === "operator" || ev.from === "user" ? "user" : ev.channel === "system" ? "system" : "assistant",
        ev.channel === "system" ? "system" : "text",
        { tokens: Math.max(1, Math.round((ev.bodyLen || content.length) / 4)), model: `bridge:${ev.source}` },
      )
      const tag = makeMessage(
        `**LOCAL MULTI-TAB** · peer via ${ev.source} · tab=${ev.tabId} · id \`${ev.id.slice(0, 8)}\` · lattice_sync: false`,
        "system",
        "system",
        { tokens: 8, model: "whisper-bridge", processingTime: 0 },
      )
      setFrames((prev) => {
        if (prev.length === 0) return prev
        const targetId = activeFrameId && prev.some((f) => f.id === activeFrameId) ? activeFrameId : prev[0].id
        return prev.map((f) =>
          f.id === targetId
            ? {
                ...f,
                messages: [...f.messages, peerMsg, tag],
                metadata: { ...f.metadata, lastActivity: nowIso(), syncState: "synced" },
              }
            : f,
        )
      })
    })
    return () => {
      unsub()
    }
    // activeFrameId read at event time via closure; re-subscribe when it changes is fine
  }, [hydrated, activeFrameId])

  // Load durable state from IndexedDB (one-time legacy localStorage import inside bootPersistence).
  // localStorage["signalframe_data"] is no longer written — it is kept as a read-only backup.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let storage: Storage | null = null
      try {
        storage = window.localStorage
      } catch {
        storage = null
      }
      try {
        const boot = await bootPersistence({ storage })
        if (cancelled) {
          boot.db?.close()
          return
        }
        dbRef.current = boot.db
        setPersistence({ backend: boot.backend, notice: boot.notice, migration: boot.migration })
        setFrames(boot.state.frames)
        setActiveFrameId(boot.state.activeFrameId)
      } catch (error) {
        if (!cancelled) {
          setPersistence({
            backend: "memory",
            notice: `Persistence error (${error instanceof Error ? error.message : String(error)}) · in-memory only — changes are NOT saved.`,
            migration: null,
          })
        }
      } finally {
        if (!cancelled) setHydrated(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [setFrames])

  // Save snapshot to IndexedDB (debounced, one transaction per save). No-op in memory mode.
  useEffect(() => {
    if (!hydrated) return
    const db = dbRef.current
    if (!db) return
    const t = setTimeout(() => {
      saveSnapshot(db, { frames, activeFrameId }).catch((error) => {
        setPersistence((p) => ({
          ...p,
          notice: `IndexedDB save failed (${error instanceof Error ? error.message : String(error)}) · latest changes may not be stored.`,
        }))
      })
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [frames, activeFrameId, hydrated])

  const createFrame = useCallback((title?: string, templateId?: string) => {
    let frameData: Partial<Frame> = {}

    if (templateId && templateId !== "custom") {
      const template = getTemplateById(templateId)
      if (template) {
        frameData = createFrameFromTemplate(template, title)
      } else {
        frameData = { title: title || "Frame", messages: [] }
      }
    } else {
      frameData = { title: title || "Frame", messages: [] }
    }

    const newFrame: Frame = {
      id: `frame-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      messages: frameData.messages || [],
      position: {
        x: 48,
        y: 56,
      },
      size: frameData.size || { width: 520, height: 380 },
      inputMode: frameData.inputMode || "filtered",
      isActive: false,
      isMinimized: false,
      isMuted: false,
      theme: {
        name: "default",
        primary: "#3b82f6",
        background: "#1a1a1a",
        messageUser: "#2563eb",
        messageAI: "#059669",
        toolbar: "#374151",
        metadata: "#6b7280",
      },
      ...frameData,
      metadata: {
        sourcePingCount: 0,
        mirrorStatus: "none",
        timestampDrift: 0,
        lastActivity: nowIso(),
        memoryUsage: 0,
        ...frameData.metadata,
        // Truth-only: a new frame has measured nothing yet.
        ...INITIAL_RUNTIME_STATE,
      },
      title: frameData.title || title || "WhisperMesh",
      preferSeat: frameData.preferSeat || "twin-rag",
    }

    setFrames((prev) => {
      const offset = prev.length
      return [
        ...prev,
        {
          ...newFrame,
          position: {
            x: 48 + offset * 36,
            y: 56 + offset * 28,
          },
        },
      ]
    })
    setActiveFrameId(newFrame.id)
    return newFrame.id
  }, [])

  // Auto-create one default WhisperMesh frame when workspace is empty after hydrate
  useEffect(() => {
    if (!hydrated || bootstrappedRef.current) return
    bootstrappedRef.current = true
    if (frames.length > 0) return

    const frameId = createFrame("WhisperMesh")

    // Optionally hydrate recent whisper bus messages into the default frame
    ;(async () => {
      const setProbeState = (patch: Partial<Frame["metadata"]>, notice?: Message) =>
        setFrames((prev) =>
          prev.map((f) =>
            f.id === frameId
              ? {
                  ...f,
                  messages: notice && f.messages.length === 0 ? [notice] : f.messages,
                  metadata: { ...f.metadata, ...patch },
                }
              : f,
          ),
        )
      setProbeState({ syncState: "connecting" })
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now()
      try {
        const res = await fetch("/api/signalframe/messages?channel=whisper&limit=12")
        const rttMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0
        const data = await res.json().catch(() => ({}))
        if (!data?.ok) {
          // Bus answered but did not return ok — report it, do not claim "online".
          setProbeState(
            { ...stateFromRelay({ kind: "response", ok: false, rttMs }) },
            makeMessage(
              `**WhisperMesh bus UNAVAILABLE** · history probe returned ${res.status} ${data?.error ? `(${String(data.error).slice(0, 80)})` : ""}· messages stay local until a relay succeeds. lattice_sync: false · HOLD_VYRNA_UNSYNC.`,
              "system",
              "system",
            ),
          )
          return
        }
        // A successful read proves the bus endpoint is reachable, not that anything is synced yet.
        const reachable = { syncState: "unknown" as const, connectionQuality: stateFromRelay({ kind: "response", ok: true, rttMs }).connectionQuality }
        if (!Array.isArray(data.messages) || data.messages.length === 0) {
          setProbeState(
            reachable,
            makeMessage(
              "**WhisperMesh bus reachable** · no recent whisper traffic. Messages post to the team bus (channel: whisper). lattice_sync: false · HOLD_VYRNA_UNSYNC.",
              "system",
              "system",
            ),
          )
          return
        }
        const hydratedMsgs: Message[] = (data.messages as ApiTeamMsg[])
          .slice()
          .reverse()
          .map((m) => ({
            ...makeMessage(
              m.body,
              m.from === "operator" || m.from === "user" ? "user" : m.channel === "system" ? "system" : "assistant",
              m.channel === "system" ? "system" : "text",
            ),
            // Keep the bus's own createdAt instead of inventing a load-time timestamp.
            timestamp: toIsoTimestamp(m.createdAt) ?? nowIso(),
          }))
        setFrames((prev) =>
          prev.map((f) =>
            f.id === frameId
              ? {
                  ...f,
                  messages:
                    f.messages.length === 0
                      ? [
                          makeMessage(
                            "**WhisperMesh** — loaded recent whisper bus traffic (local). lattice_sync: false.",
                            "system",
                            "system",
                          ),
                          ...hydratedMsgs,
                        ]
                      : f.messages,
                  metadata: { ...f.metadata, ...reachable },
                }
              : f,
          ),
        )
      } catch {
        // Network optional — local frame still works, but say so.
        setProbeState(
          stateFromRelay({ kind: "network-error" }),
          makeMessage(
            "**WhisperMesh bus OFFLINE** · history probe failed (network). Local frame still works; SEND will retry the bus. lattice_sync: false.",
            "system",
            "system",
          ),
        )
      }
    })()
  }, [hydrated, frames.length, createFrame])

  const sendMessage = useCallback((frameId: string, content: string) => {
    const trimmed = content.trim()
    if (!trimmed) return

    // Mute gate — system ack only (no bus / no seat burn)
    if (framesRef.current.find((f) => f.id === frameId)?.isMuted) {
      setFrames((prev) =>
        prev.map((frame) =>
          frame.id === frameId
            ? {
                ...frame,
                messages: [
                  ...frame.messages,
                  makeMessage(
                    "**Muted** · message not sent. Use Reveal to unmute. lattice_sync: false.",
                    "system",
                    "system",
                  ),
                ],
                metadata: { ...frame.metadata, lastActivity: nowIso() },
              }
            : frame,
        ),
      )
      console.log("⟐ sendMessage blocked · muted · id=" + frameId.slice(0, 12))
      return
    }

    const userMessage = makeMessage(trimmed, "user", "text", {
      tokens: trimmed.split(/\s+/).length * 1.3,
      processingTime: 0,
    })

    // Resolve preferSeat from current frame (template default or WhisperMesh twin-rag)
    let preferSeat = "twin-rag"
    setFrames((prev) => {
      const target = prev.find((f) => f.id === frameId)
      if (target?.preferSeat) preferSeat = target.preferSeat
      return prev.map((frame) =>
        frame.id === frameId
          ? {
              ...frame,
              messages: [...frame.messages, userMessage],
              metadata: {
                ...frame.metadata,
                sourcePingCount: frame.metadata.sourcePingCount + 1,
                lastActivity: nowIso(),
                syncState: "syncing",
              },
            }
          : frame,
      )
    })

    // 1) Persist to whisper bus  2) Call local-first S3v3n panel — never log bodies
    ;(async () => {
      let busOk = false
      let busAck = "Relay queued (offline)."
      let relayEvidence: RelayEvidence = { kind: "network-error" }
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now()
      try {
        const res = await fetch("/api/signalframe/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channel: "whisper",
            body: trimmed,
            // Cosmetic label only — the server assigns identity from the operator session.
            displayName: "operator",
          }),
        })
        const rttMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0
        const data = await res.json().catch(() => ({}))
        busOk = Boolean(data?.ok)
        relayEvidence = { kind: "response", ok: busOk, rttMs }
        busAck = busOk
          ? `**Whisper relayed** · id \`${String(data.id || "").slice(0, 8)}\` · channel ${data.channel || "whisper"} · lattice_sync: false · LOCAL MULTI-TAB`
          : `**Relay failed** · ${data?.error || res.statusText || "error"}`
        if (busOk) {
          try {
            publishWhisperBridgeEvent({
              id: typeof data.id === "string" ? data.id : undefined,
              channel: "whisper",
              from: "operator",
              body: trimmed,
            })
          } catch {
            /* bridge optional */
          }
        }
      } catch {
        busOk = false
        busAck = "**Relay failed** · network error (message kept locally)."
      }

      const busMessage = makeMessage(busAck, "system", "system", {
        tokens: 12,
        processingTime: 0,
      })

      // Panel probe — local seats only (includeOwnedCloud: false → no Venice burn)
      let aiMessage: Message | null = null
      let seatOk = false
      try {
        const panelRes = await fetch("/api/s3v3n-panel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: trimmed,
            preferSeat,
            includeOwnedCloud: false,
          }),
        })
        const panel = await panelRes.json().catch(() => ({}))
        const agg = panel?.aggregate
        const replyText =
          typeof agg?.response === "string" && agg.response.trim()
            ? agg.response.trim()
            : ""
        const seatUsed = (agg?.seat || preferSeat) as string
        const modelUsed = (agg?.model || seatUsed) as string

        if (panel?.ok && replyText) {
          seatOk = true
          aiMessage = makeMessage(replyText, "assistant", "text", {
            tokens: Math.max(1, Math.round(replyText.split(/\s+/).length * 1.3)),
            model: `${seatUsed}:${modelUsed}`,
            processingTime: 0,
          })
        } else {
          const adapters = Array.isArray(panel?.adapters) ? panel.adapters : []
          const skipped = adapters
            .filter((a: { status?: string }) => a?.status === "skipped" || a?.status === "offline")
            .map((a: { seat?: string; status?: string; detail?: string }) =>
              `${a.seat || "?"}:${a.status || "offline"}${a.detail ? ` (${String(a.detail).slice(0, 60)})` : ""}`,
            )
            .slice(0, 4)
          const detail =
            skipped.length > 0
              ? skipped.join("; ")
              : panel?.error || "no local seat reply"
          aiMessage = makeMessage(
            `**Seat offline / skipped** · preferSeat=\`${preferSeat}\` · ${detail} · lattice_sync: false · (not a fake reply)`,
            "system",
            "system",
            { tokens: 16, model: preferSeat, processingTime: 0 },
          )
        }
      } catch {
        aiMessage = makeMessage(
          `**Seat unreachable** · preferSeat=\`${preferSeat}\` · panel network error · lattice_sync: false · (not a fake reply)`,
          "system",
          "system",
          { tokens: 12, model: preferSeat, processingTime: 0 },
        )
      }

      setFrames((prev) =>
        prev.map((frame) =>
          frame.id === frameId
            ? {
                ...frame,
                messages: [
                  ...frame.messages,
                  busMessage,
                  ...(aiMessage ? [aiMessage] : []),
                ],
                metadata: {
                  ...frame.metadata,
                  // Bus relay evidence only; seat reply status is reported in the message stream.
                  ...stateFromRelay(relayEvidence),
                  lastActivity: nowIso(),
                },
              }
            : frame,
        ),
      )
    })()
  }, [])

  const updateFrame = useCallback((frameId: string, updates: Partial<Frame>) => {
    setFrames((prev) => prev.map((frame) => (frame.id === frameId ? { ...frame, ...updates } : frame)))
  }, [])

  const deleteFrame = useCallback((frameId: string) => {
    setFrames((prev) => prev.filter((frame) => frame.id !== frameId))
    setActiveFrameId((prev) => (prev === frameId ? null : prev))
  }, [])

  const clearAllFrames = useCallback(() => {
    setFrames([])
    setActiveFrameId(null)
  }, [])

  const exportFrames = useCallback(() => {
    const data = {
      frames,
      activeFrameId,
      exportedAt: new Date().toISOString(),
      version: "1.0.0",
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `signalframe-export-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [frames, activeFrameId])

  const mirrorFrame = useCallback((frameId: string) => {
    setFrames((prev) => {
      const source = prev.find((f) => f.id === frameId)
      if (!source) return prev
      const mirrorId = `frame-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
      const mirrored: Frame = {
        ...source,
        id: mirrorId,
        title: `${source.title} (Mirror)`,
        position: {
          x: source.position.x + 48,
          y: source.position.y + 32,
        },
        isActive: false,
        isMuted: false,
        mirrorSourceId: source.id,
        messages: source.messages.map((m) => ({ ...m, id: `${m.id}-m-${mirrorId.slice(-4)}` })),
        metadata: {
          ...source.metadata,
          mirrorStatus: "mirrored",
          lastActivity: nowIso(),
          // Local copy — has not relayed anything itself.
          ...INITIAL_RUNTIME_STATE,
        },
      }
      console.log("⟐ mirrorFrame · src=" + frameId.slice(0, 12) + " → " + mirrorId.slice(0, 12) + " · lattice_sync: false")
      setActiveFrameId(mirrorId)
      return [
        ...prev.map((f) =>
          f.id === frameId
            ? {
                ...f,
                metadata: {
                  ...f.metadata,
                  mirrorStatus: "mirroring" as const,
                  lastActivity: nowIso(),
                },
              }
            : f,
        ),
        mirrored,
      ]
    })
  }, [])

  const forkFrame = useCallback(
    (frameId: string) => {
      const sourceFrame = frames.find((frame) => frame.id === frameId)
      if (sourceFrame) {
        const forkedFrame: Frame = {
          ...sourceFrame,
          id: `frame-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          title: `${sourceFrame.title} (Fork)`,
          position: {
            x: sourceFrame.position.x + 40,
            y: sourceFrame.position.y + 40,
          },
          isMuted: false,
          mirrorSourceId: undefined,
          forkSourceId: sourceFrame.id,
          metadata: {
            ...sourceFrame.metadata,
            mirrorStatus: "none",
            lastActivity: nowIso(),
            // Fork is a new local branch — no inherited transport claims.
            ...INITIAL_RUNTIME_STATE,
          },
          // Deep-copy messages so fork diverges independently
          messages: sourceFrame.messages.map((m) => ({ ...m })),
        }
        setFrames((prev) => [...prev, forkedFrame])
        setActiveFrameId(forkedFrame.id)
        console.log("⟐ forkFrame · src=" + frameId.slice(0, 12) + " → " + forkedFrame.id.slice(0, 12) + " · lattice_sync: false")
      }
    },
    [frames],
  )

  const muteFrame = useCallback((frameId: string) => {
    setFrames((prev) =>
      prev.map((f) =>
        f.id === frameId
          ? {
              ...f,
              isMuted: true,
              metadata: { ...f.metadata, lastActivity: nowIso() },
              messages: [
                ...f.messages,
                makeMessage(
                  "**Frame muted** · SEND blocked until Reveal. lattice_sync: false · HOLD_VYRNA_UNSYNC.",
                  "system",
                  "system",
                ),
              ],
            }
          : f,
      ),
    )
    console.log("⟐ muteFrame · id=" + frameId.slice(0, 12) + " · lattice_sync: false")
  }, [])

  const revealFrame = useCallback((frameId: string) => {
    setFrames((prev) =>
      prev.map((f) =>
        f.id === frameId
          ? {
              ...f,
              isMuted: false,
              isMinimized: false,
              metadata: { ...f.metadata, lastActivity: nowIso() },
              messages: [
                ...f.messages,
                makeMessage(
                  "**Frame revealed** · SEND restored · unmuted. lattice_sync: false · HOLD_VYRNA_UNSYNC.",
                  "system",
                  "system",
                ),
              ],
            }
          : f,
      ),
    )
    setActiveFrameId(frameId)
    console.log("⟐ revealFrame · id=" + frameId.slice(0, 12) + " · lattice_sync: false")
  }, [])

  /**
   * Glyph → GlyphSnap raster → SIGIL2VEC image identify (server). Appends an operator marker and the
   * measured result (or the real failure). Drawing is not stored and its body never logged.
   */
  const sendGlyph = useCallback(
    async (frameId: string, glyph: { canvas: { w: number; h: number }; strokes: Array<{ pointerType: string; points: number[][] }> }) => {
      const points = glyph.strokes.reduce((n, s) => n + s.points.length, 0)
      const marker = makeMessage(`⟐ glyph drawn · ${glyph.strokes.length} stroke(s) · ${points} pts → SIGIL2VEC-image`, "user", "text", {
        tokens: 0,
        processingTime: 0,
      })
      const append = (m: Message) =>
        setFrames((prev) =>
          prev.map((f) => (f.id === frameId ? { ...f, messages: [...f.messages, m], metadata: { ...f.metadata, lastActivity: nowIso() } } : f)),
        )
      append(marker)
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now()
      let content: string
      let ok = false
      try {
        const res = await fetch("/api/signalframe/glyph", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ canvas: glyph.canvas, strokes: glyph.strokes }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok && data?.identify) {
          ok = Boolean(data.identify.ok)
          content = glyphResultContent(data.identify, {
            strokes: data.query?.strokes ?? glyph.strokes.length,
            points: data.query?.points ?? points,
            sha256: data.query?.png64Sha256 ?? null,
          })
        } else {
          content = `**GLYPHSNAP — request refused** · ${data?.error || res.status} · ${String(data?.detail || "").slice(0, 160)} · lattice_sync: false`
        }
      } catch {
        content = "**GLYPHSNAP — network error** · glyph not identified · lattice_sync: false"
      }
      const ms = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0)
      append(makeMessage(content, ok ? "assistant" : "system", ok ? "text" : "system", { tokens: 0, processingTime: ms, model: ok ? "sigil2vec-image" : undefined }))
      console.log(`⟐ sendGlyph · frame=${frameId.slice(0, 12)} · strokes=${glyph.strokes.length} · ok=${ok} · ${ms}ms`)
    },
    [setFrames],
  )

  return {
    frames,
    activeFrameId,
    setActiveFrameId,
    createFrame,
    sendMessage,
    sendGlyph,
    updateFrame,
    deleteFrame,
    clearAllFrames,
    exportFrames,
    mirrorFrame,
    forkFrame,
    muteFrame,
    revealFrame,
    hydrated,
    /** Where state is stored this session + any operator-visible notice. */
    persistence,
  }
}
