"use client"

import { useState, useEffect } from "react"
import { byteEntropy, entropyProfile, escapeHtml } from "@/lib/live/message-metrics"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { Activity, Eye, Lock, Unlock } from "lucide-react"

interface Message {
  id: string
  channel: string
  timestamp: string
  encrypted: boolean
  decryptedPreview: string
  fullContent: string
  /** measured Shannon entropy of the body (0–1) */
  entropy: number
  /** no RF capture backs the message store — null renders as "—" */
  signalStrength: number | null
  from: string
}

export default function MessagesPage() {
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null)
  const [showTracePanel, setShowTracePanel] = useState(false)
  // Real messages from the hub's AES-256-GCM message store (GET /api/live/messages).
  const [messages, setMessages] = useState<Message[]>([])
  const [feed, setFeed] = useState<string | null>("Enter the hub token to read messages (GET /api/live/messages needs it)")
  // Hub token kept in memory only (never stored); message bodies are a protected content read.
  const [hubToken, setHubToken] = useState("")

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!hubToken) return
      try {
        const r = await fetch("/api/live/messages?limit=200", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${hubToken}` },
        })
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status >= 400 || !body.ok) {
          setFeed(`messages unavailable: ${body.error || `HTTP ${r.status}`}`)
          return
        }
        const rows: Array<{ id: string; ts: string; from: string; to: string; body: string; channel: string }> = Array.isArray(body.messages)
          ? body.messages
          : []
        setMessages(
          rows
            .slice()
            .reverse()
            .map((m) => ({
              id: m.id,
              channel: m.channel,
              timestamp: new Date(m.ts).toLocaleString(),
              encrypted: true, // stored encrypted at rest (AES-256-GCM); shown decrypted here
              decryptedPreview: m.body.length > 80 ? `${m.body.slice(0, 80)}…` : m.body,
              fullContent: m.body,
              entropy: byteEntropy(m.body),
              signalStrength: null,
              from: m.from,
            })),
        )
        setFeed(rows.length ? null : "No messages in the store yet (POST /api/live/messages or the hub messenger adds them).")
      } catch (e) {
        if (!cancelled) setFeed(e instanceof Error ? e.message : "network error")
      }
    }
    void load()
    const t = setInterval(load, 15000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [hubToken])

  const renderMarkdown = (content: string) => {
    return escapeHtml(content)
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.*?)\*/g, "<em>$1</em>")
      .replace(/`(.*?)`/g, '<code class="bg-gray-800 px-1 rounded">$1</code>')
  }

  const getEntropyColor = (entropy: number) => {
    if (entropy > 0.8) return "text-red-400"
    if (entropy > 0.6) return "text-yellow-400"
    return "text-green-400"
  }

  // Entropy across 20 chunks of the message body (measured; replaces a noise-added "signal" graph)
  const generateSignalGraph = (content: string) => entropyProfile(content, 20)

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="MESSAGES - SECURE COMMUNICATIONS" />
        <main className="hub-shell-scroll p-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-full">
            {/* Messages List */}
            <div className="lg:col-span-2 space-y-4">
              <TechPanel title="INTERCEPTED MESSAGES" cornerAccent borderAccent>
                <div className="space-y-3">
                  <input
                    type="password"
                    value={hubToken}
                    onChange={(e) => setHubToken(e.target.value)}
                    placeholder="Hub token (memory only)"
                    aria-label="Hub token"
                    className="mb-2 w-full rounded border border-gray-700 bg-black/40 px-2 py-1 text-xs font-mono text-gray-200"
                  />
                  {feed && <p className="text-xs text-yellow-300 font-mono">{feed}</p>}
                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`bg-dark-100/10 p-4 rounded border transition-all cursor-pointer ${
                        selectedMessage === message.id
                          ? "border-green-400 bg-green-400/10"
                          : "border-dark-300/20 hover:border-green-400/50"
                      }`}
                      onClick={() => setSelectedMessage(message.id)}
                    >
                      {/* Message Header */}
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <Badge variant="outline" className="text-green-400">
                            {message.channel}
                          </Badge>
                          <span className="text-xs text-gray-400 font-mono">{message.timestamp}</span>
                          {message.encrypted ? (
                            <Lock size={12} className="text-red-400" />
                          ) : (
                            <Unlock size={12} className="text-green-400" />
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <TechButton
                            onClick={(e) => {
                              e.stopPropagation()
                              setShowTracePanel(true)
                              setSelectedMessage(message.id)
                            }}
                            variant="outline"
                            size="sm"
                          >
                            <Activity size={12} />
                            Trace Signal
                          </TechButton>
                        </div>
                      </div>

                      {/* Decrypted Preview */}
                      <div className="mb-2">
                        <div className="text-sm text-gray-300">{message.decryptedPreview}</div>
                      </div>

                      {/* Metadata */}
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-1">
                            <span className="text-gray-400">Entropy:</span>
                            <span className={getEntropyColor(message.entropy)}>
                              {(message.entropy * 100).toFixed(0)}%
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Activity size={10} />
                            <span className="text-gray-400" title="no RF capture behind the message store">
                              {message.signalStrength === null ? "signal —" : `${message.signalStrength}%`}
                            </span>
                          </div>
                        </div>

                        {message.entropy > 0.8 && (
                          <Badge variant="outline" className="text-red-400">
                            HIGH ENTROPY
                          </Badge>
                        )}
                      </div>

                      {/* Noise Detection Overlay */}
                      {message.entropy > 0.8 && (
                        <div className="mt-2 p-2 bg-red-400/10 border border-red-400/30 rounded">
                          <div className="text-xs text-red-400 flex items-center gap-1">
                            <Eye size={10} />
                            High-entropy pattern detected - possible noise or advanced encryption
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </TechPanel>

              {/* Full Message Content */}
              {selectedMessage && (
                <TechPanel title="MESSAGE CONTENT" cornerAccent borderAccent>
                  {(() => {
                    const message = messages.find((m) => m.id === selectedMessage)
                    if (!message) return null

                    return (
                      <div className="space-y-4">
                        <div className="flex items-center gap-4 text-sm">
                          <Badge variant="default">{message.channel}</Badge>
                          <span className="text-gray-400">{message.timestamp}</span>
                          <Badge variant={message.encrypted ? "outline" : "default"}>
                            {message.encrypted ? "ENCRYPTED" : "PLAINTEXT"}
                          </Badge>
                        </div>

                        <div
                          className="bg-dark-100/10 p-4 rounded border border-dark-300/20 text-sm leading-relaxed"
                          dangerouslySetInnerHTML={{
                            __html: renderMarkdown(message.fullContent),
                          }}
                        />
                      </div>
                    )
                  })()}
                </TechPanel>
              )}
            </div>

            {/* Signal Trace Panel */}
            {showTracePanel && selectedMessage && (
              <div className="space-y-4">
                <TechPanel title="SIGNAL TRACE" cornerAccent borderAccent>
                  {(() => {
                    const message = messages.find((m) => m.id === selectedMessage)
                    if (!message) return null

                    const signalData = generateSignalGraph(message.fullContent)

                    return (
                      <div className="space-y-4">
                        <div className="flex justify-between items-center">
                          <h4 className="text-sm font-bold text-green-400">Channel {message.channel}</h4>
                          <TechButton onClick={() => setShowTracePanel(false)} variant="outline" size="sm">
                            Close
                          </TechButton>
                        </div>

                        {/* Signal Strength Graph */}
                        <div className="bg-black/30 p-4 rounded">
                          <div className="h-24 flex items-end justify-between gap-1">
                            {signalData.map((value, index) => (
                              <div
                                key={index}
                                className="bg-gradient-to-t from-green-400 via-yellow-400 to-red-400 w-2 transition-all duration-200"
                                style={{ height: `${value}%` }}
                              />
                            ))}
                          </div>
                          <div className="flex justify-between text-xs text-gray-400 mt-2">
                            <span>start of message</span>
                            <span>entropy per chunk</span>
                            <span>end</span>
                          </div>
                        </div>

                        {/* Signal Metrics */}
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-gray-400">Signal Strength:</span>
                            <span className="text-gray-400">{message.signalStrength === null ? "— (not an RF capture)" : `${message.signalStrength}%`}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">From:</span>
                            <span className="text-green-400">{message.from}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">Entropy:</span>
                            <span className="text-green-400">{(message.entropy * 8).toFixed(2)} bits/byte</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-400">Encryption:</span>
                            <span className={message.encrypted ? "text-red-400" : "text-green-400"}>
                              {message.encrypted ? "AES-256-GCM at rest" : "None"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })()}
                </TechPanel>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
