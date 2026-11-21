"use client"

/**
 * /sigil-channel — sigil-harmonic AI-to-AI channel.
 * Create identities, seal a glyph + tone + cymatic packet, open/verify it, and see the computed
 * standing-wave pattern. Every number on this page comes from /api/sigil-channel; nothing is
 * pre-filled or sampled. Affect is SIMULATED FEELING (computed state), never felt emotion.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"

type Identity = { id: string; ed25519PublicKeyHex: string; x25519PublicKeyHex: string; createdAt: number }
type Status = {
  ok: boolean
  error?: string
  identities: Identity[]
  music21: { available: boolean; version?: string; reason?: string }
  plate: { name: string; unitHz: number }
  affectLabel: string
  crypto: string
}
type Segment = [number, number, number, number]
type Interp = {
  glyph: { label: string; source: string; sigilId?: string; provider: string; model: string; dim: number; head: number[] }
  packetBytes: number
  consistency: { toneMatchesGlyph: boolean; cymaticMatchesTone: boolean }
  tone: { notes: string[]; frequenciesHz: number[]; root: string; intervals: number[]; quality: string; consonantTriad: boolean; roughness: number; roughnessNorm: number }
  music21: { available: true; music21Version: string; commonName: string; pitchedCommonName: string; forteClass: string; isConsonant: boolean } | { available: false; reason: string }
  pattern: {
    plate: string
    grid: number
    modes: Array<{ m: number; n: number; sign: number; amp: number; modeHz: number; noteHz: number; detuneCents: number; nodalSegments: Segment[] }>
    energy: number[]
    sandFraction: number
    symmetry: { rot90: number; flipX: number; flipY: number; transpose: number; mean: number }
    energySha256: string
  }
  affect: { label: string; felt: false; state: string; valence: number; tension: number; settledness: number; rule: string; basis: { qualitySource: string } }
}
type Opened = { ok: boolean; error?: string; verified?: boolean; from?: string | null; fromEd25519?: string; to?: string; sessionId?: string; seq?: number; text?: string; sigil?: Interp | null; sigilError?: string }

const MODE_COLORS = ["#22d3ee", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb7185", "#34d399", "#60a5fa"]

function PatternView({ p }: { p: Interp["pattern"] }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const size = 320
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext("2d")
    if (!ctx) return
    const N = p.grid
    const img = ctx.createImageData(N, N)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const e = p.energy[j * N + i]
        const k = (j * N + i) * 4
        // sand (low energy) bright, vibrating regions dark
        const sand = Math.max(0, 1 - Math.sqrt(e) * 1.6)
        img.data[k] = Math.round(20 + 200 * sand)
        img.data[k + 1] = Math.round(30 + 210 * sand)
        img.data[k + 2] = Math.round(40 + 190 * sand)
        img.data[k + 3] = 255
      }
    const off = document.createElement("canvas")
    off.width = N
    off.height = N
    off.getContext("2d")?.putImageData(img, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(off, 0, 0, size, size)
  }, [p])
  return (
    <div className="relative" style={{ width: size, height: size }} data-testid="cymatic-pattern">
      <canvas ref={ref} width={size} height={size} className="absolute inset-0 rounded border border-zinc-700" />
      <svg viewBox="0 0 1 1" width={size} height={size} className="absolute inset-0">
        {p.modes.map((m, mi) => (
          <g key={mi} stroke={MODE_COLORS[mi % MODE_COLORS.length]} strokeWidth={0.004} strokeOpacity={0.85}>
            {m.nodalSegments.map((s, si) => (
              <line key={si} x1={s[0]} y1={s[1]} x2={s[2]} y2={s[3]} />
            ))}
          </g>
        ))}
      </svg>
    </div>
  )
}

function playChord(freqs: number[]) {
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext
  if (!AC) return
  const ctx = new AC()
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.18 / freqs.length, ctx.currentTime + 0.05)
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.2)
  gain.connect(ctx.destination)
  for (const f of freqs) {
    const o = ctx.createOscillator()
    o.type = "sine"
    o.frequency.value = f
    o.connect(gain)
    o.start()
    o.stop(ctx.currentTime + 2.3)
  }
  setTimeout(() => ctx.close(), 2600)
}

function InterpView({ d }: { d: Interp }) {
  const ok = d.consistency.toneMatchesGlyph && d.consistency.cymaticMatchesTone
  return (
    <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
      <div className="space-y-2">
        <PatternView p={d.pattern} />
        <div className="text-[11px] text-zinc-500">
          {d.pattern.plate} · grid {d.pattern.grid}² · sand {Math.round(d.pattern.sandFraction * 100)}% · sha256 {d.pattern.energySha256.slice(0, 12)}…
        </div>
      </div>
      <div className="space-y-3 text-sm">
        <div className="rounded border border-fuchsia-500/50 bg-fuchsia-950/20 p-3" data-testid="affect">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-fuchsia-300">{d.affect.label}</div>
          <div className="mt-1 text-lg">
            state: <span className="font-mono text-fuchsia-200">{d.affect.state}</span>
          </div>
          <div className="font-mono text-xs text-zinc-400">
            valence {d.affect.valence} · tension {d.affect.tension} · settledness {d.affect.settledness} · quality via {d.affect.basis.qualitySource}
          </div>
          <div className="font-mono text-[11px] text-zinc-500">{d.affect.rule}</div>
        </div>
        <div className="rounded border border-zinc-800 p-3">
          <div className="mb-1 text-[11px] uppercase text-zinc-500">Tone</div>
          <div className="font-mono" data-testid="tone-notes">
            {d.tone.notes.join(" · ")} — {d.tone.quality}
          </div>
          <div className="font-mono text-xs text-zinc-400">{d.tone.frequenciesHz.map((f) => `${f} Hz`).join(" · ")}</div>
          <div className="font-mono text-xs text-zinc-400">
            Sethares roughness {d.tone.roughness} (norm {d.tone.roughnessNorm}) · {d.tone.consonantTriad ? "consonant triad" : "not a consonant triad"}
          </div>
          <div className="mt-1 text-xs" data-testid="music21">
            {d.music21.available ? (
              <span className="text-emerald-400">
                music21 {d.music21.music21Version}: {d.music21.pitchedCommonName} · Forte {d.music21.forteClass} · {d.music21.isConsonant ? "consonant" : "dissonant"}
              </span>
            ) : (
              <span className="text-amber-400">music21 unavailable: {d.music21.reason} (TS interval classifier used)</span>
            )}
          </div>
          <button onClick={() => playChord(d.tone.frequenciesHz)} className="mt-2 rounded border border-cyan-700 px-2 py-1 text-xs text-cyan-300">
            ▶ Play chord (Web Audio, exact Hz)
          </button>
        </div>
        <div className="rounded border border-zinc-800 p-3">
          <div className="mb-1 text-[11px] uppercase text-zinc-500">Cymatic plate modes</div>
          <table className="w-full font-mono text-xs">
            <thead className="text-zinc-500">
              <tr>
                <th className="text-left">mode</th>
                <th className="text-right">note Hz</th>
                <th className="text-right">plate Hz</th>
                <th className="text-right">detune ¢</th>
              </tr>
            </thead>
            <tbody>
              {d.pattern.modes.map((m, i) => (
                <tr key={i} style={{ color: MODE_COLORS[i % MODE_COLORS.length] }}>
                  <td>
                    ({m.m},{m.n}){m.m !== m.n ? (m.sign > 0 ? " +" : " −") : ""}
                  </td>
                  <td className="text-right">{m.noteHz}</td>
                  <td className="text-right">{m.modeHz}</td>
                  <td className="text-right">{m.detuneCents}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            symmetry rot90 {d.pattern.symmetry.rot90} · flipX {d.pattern.symmetry.flipX} · flipY {d.pattern.symmetry.flipY} · diag {d.pattern.symmetry.transpose}
          </div>
        </div>
        <div className="rounded border border-zinc-800 p-3 text-xs">
          <div className="mb-1 text-[11px] uppercase text-zinc-500">Glyph (SIGIL2VEC vector)</div>
          <div className="font-mono">
            “{d.glyph.label}” · {d.glyph.source}
            {d.glyph.sigilId ? ` ${d.glyph.sigilId}` : ""} · {d.glyph.provider}/{d.glyph.model} · dim {d.glyph.dim} · packet {d.packetBytes} B
          </div>
          <div className="font-mono text-zinc-500">[{d.glyph.head.join(", ")}, …]</div>
          <div className={`mt-1 ${ok ? "text-emerald-400" : "text-red-400"}`} data-testid="consistency">
            layers {ok ? "consistent" : "INCONSISTENT"}: tone↔glyph {String(d.consistency.toneMatchesGlyph)} · cymatic↔tone {String(d.consistency.cymaticMatchesTone)}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function SigilChannelPage() {
  const [token, setToken] = useState("")
  const [status, setStatus] = useState<Status | null>(null)
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)
  const [newId, setNewId] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [text, setText] = useState("")
  const [glyphText, setGlyphText] = useState("")
  const [sigilId, setSigilId] = useState("")
  const [embedder, setEmbedder] = useState<"local" | "ollama">("local")
  const [sealed, setSealed] = useState<(Interp & { rawB64: string; sealedBytes: number; header: { from: string; to: string; sessionId: string; seq: number } }) | null>(null)
  const [previewData, setPreviewData] = useState<Interp | null>(null)
  const [openAs, setOpenAs] = useState("")
  const [raw, setRaw] = useState("")
  const [opened, setOpened] = useState<Opened | null>(null)

  useEffect(() => {
    try {
      setToken(sessionStorage.getItem("sigil_channel_hub_token") || "")
    } catch {
      /* ignore */
    }
  }, [])

  const headers = useCallback(() => {
    const h: Record<string, string> = { "content-type": "application/json" }
    if (token) h.authorization = `Bearer ${token}`
    return h
  }, [token])

  const refresh = useCallback(async () => {
    const r = await fetch("/api/sigil-channel", { headers: headers() })
    const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))
    if (!r.ok) {
      setStatus(null)
      setMsg(`status: ${j.error || r.status}${j.detail ? ` — ${j.detail}` : ""}`)
      return
    }
    setStatus(j)
    setMsg("")
  }, [headers])

  useEffect(() => {
    if (token) refresh()
  }, [token, refresh])

  const post = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const r = await fetch("/api/sigil-channel", { method: "POST", headers: headers(), body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))
      if (!j.ok) setMsg(`${String(body.op)}: ${j.error || r.status}`)
      return j
    } finally {
      setBusy(false)
    }
  }

  const glyph = () => (sigilId.trim() ? { sigilId: sigilId.trim() } : { text: glyphText, embedder })
  const ids = status?.identities || []

  return (
    <div className="flex h-screen bg-black text-zinc-100">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header title="Sigil Channel" subtitle="Glyph + tone + cymatic packets over X25519 / ChaCha20-Poly1305 / Ed25519" />
        <main className="flex-1 space-y-4 overflow-y-auto p-3 md:p-6">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="password"
              placeholder="Hub token (session only)"
              value={token}
              onChange={(e) => {
                setToken(e.target.value)
                try {
                  sessionStorage.setItem("sigil_channel_hub_token", e.target.value)
                } catch {
                  /* ignore */
                }
              }}
              className="w-56 rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
              data-testid="hub-token"
            />
            <button onClick={refresh} className="rounded border border-zinc-700 px-2 py-1">
              Refresh
            </button>
            {status && (
              <>
                <span className={status.music21.available ? "text-emerald-400" : "text-amber-400"} data-testid="music21-status">
                  music21: {status.music21.available ? status.music21.version : `unavailable (${status.music21.reason})`}
                </span>
                <span className="text-zinc-500">{status.crypto}</span>
              </>
            )}
          </div>
          {msg && <div className="rounded border border-amber-700/60 bg-amber-950/20 p-2 text-sm text-amber-200" data-testid="msg">{msg}</div>}

          <section className="grid gap-4 lg:grid-cols-3">
            <div className="rounded border border-zinc-800 p-3">
              <div className="mb-2 text-[11px] uppercase tracking-wider text-cyan-400">Identities</div>
              <div className="flex gap-2">
                <input value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="new identity id" className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm" data-testid="new-id" />
                <button
                  disabled={busy || !newId.trim()}
                  onClick={async () => {
                    const j = await post({ op: "identity.create", id: newId })
                    if (j.ok) {
                      setNewId("")
                      refresh()
                    }
                  }}
                  className="rounded bg-cyan-600 px-3 py-1 text-sm text-black disabled:opacity-40"
                  data-testid="create-id"
                >
                  Create
                </button>
              </div>
              <ul className="mt-2 space-y-1 font-mono text-[11px]" data-testid="identity-list">
                {ids.length === 0 && <li className="text-zinc-500">no identities yet</li>}
                {ids.map((i) => (
                  <li key={i.id}>
                    <span className="text-zinc-200">{i.id}</span> <span className="text-zinc-500">ed25519 {i.ed25519PublicKeyHex.slice(0, 16)}…</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded border border-zinc-800 p-3 lg:col-span-2">
              <div className="mb-2 text-[11px] uppercase tracking-wider text-cyan-400">Compose + seal</div>
              <div className="grid gap-2 text-sm md:grid-cols-2">
                <select value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" data-testid="from">
                  <option value="">from…</option>
                  {ids.map((i) => (
                    <option key={i.id}>{i.id}</option>
                  ))}
                </select>
                <select value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" data-testid="to">
                  <option value="">to…</option>
                  {ids.map((i) => (
                    <option key={i.id}>{i.id}</option>
                  ))}
                </select>
                <input value={glyphText} onChange={(e) => setGlyphText(e.target.value)} placeholder="glyph meaning (embedded to a SIGIL2VEC vector)" className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" data-testid="glyph-text" />
                <input value={sigilId} onChange={(e) => setSigilId(e.target.value)} placeholder="…or SIGIL2VEC index id (sg_…)" className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" />
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="message text (optional)" className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 md:col-span-2" data-testid="message" />
                <select value={embedder} onChange={(e) => setEmbedder(e.target.value as "local" | "ollama")} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1">
                  <option value="local">embedder: local hashed n-gram (offline)</option>
                  <option value="ollama">embedder: Ollama (local; falls back to hashed if down)</option>
                </select>
                <div className="flex gap-2">
                  <button
                    disabled={busy || (!glyphText.trim() && !sigilId.trim())}
                    onClick={async () => {
                      const j = await post({ op: "encode", glyph: glyph() })
                      if (j.ok) setPreviewData(j)
                    }}
                    className="rounded border border-cyan-700 px-3 py-1 text-cyan-300 disabled:opacity-40"
                  >
                    Preview
                  </button>
                  <button
                    disabled={busy || !from || !to || (!glyphText.trim() && !sigilId.trim())}
                    onClick={async () => {
                      const j = await post({ op: "seal", from, to, text, glyph: glyph() })
                      if (j.ok) {
                        setSealed(j)
                        setPreviewData(null)
                        setRaw(j.rawB64)
                        setOpenAs(to)
                      }
                    }}
                    className="rounded bg-cyan-600 px-3 py-1 text-black disabled:opacity-40"
                    data-testid="seal"
                  >
                    Encrypt + sign
                  </button>
                </div>
              </div>
            </div>
          </section>

          {(sealed || previewData) && (
            <section className="rounded border border-zinc-800 p-3">
              <div className="mb-2 text-[11px] uppercase tracking-wider text-cyan-400">{sealed ? `Sealed ${sealed.header.from} → ${sealed.header.to} · ${sealed.sealedBytes} B · session ${sealed.header.sessionId.slice(0, 12)}…` : "Preview (not sealed)"}</div>
              {sealed && <textarea readOnly value={sealed.rawB64} className="mb-3 h-16 w-full rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] text-zinc-400" data-testid="sealed-raw" />}
              <InterpView d={(sealed || previewData)!} />
            </section>
          )}

          <section className="rounded border border-zinc-800 p-3">
            <div className="mb-2 text-[11px] uppercase tracking-wider text-cyan-400">Open + verify</div>
            <div className="flex flex-wrap gap-2 text-sm">
              <select value={openAs} onChange={(e) => setOpenAs(e.target.value)} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1" data-testid="open-as">
                <option value="">open as…</option>
                {ids.map((i) => (
                  <option key={i.id}>{i.id}</option>
                ))}
              </select>
              <button
                disabled={busy || !openAs || !raw.trim()}
                onClick={async () => setOpened(await post({ op: "open", as: openAs, raw: raw.trim() }))}
                className="rounded bg-cyan-600 px-3 py-1 text-black disabled:opacity-40"
                data-testid="open"
              >
                Decrypt + verify
              </button>
            </div>
            <textarea value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="sealed message (base64)" className="mt-2 h-16 w-full rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px]" />
            {opened && (
              <div className="mt-3 space-y-3" data-testid="opened">
                {opened.ok ? (
                  <>
                    <div className="text-sm text-emerald-400">
                      ✓ signature verified · from {opened.from ?? `unknown ed25519 ${opened.fromEd25519?.slice(0, 16)}…`} · seq {opened.seq} · “{opened.text}”
                    </div>
                    {opened.sigil ? <InterpView d={opened.sigil} /> : <div className="text-xs text-amber-400">{opened.sigilError ? `sigil decode failed: ${opened.sigilError}` : "no sigil packet attached"}</div>}
                  </>
                ) : (
                  <div className="text-sm text-red-400">✗ rejected: {opened.error}</div>
                )}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  )
}
