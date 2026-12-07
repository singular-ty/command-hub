"use client"

/**
 * /shdl/photon-qudit — Photon-Qudit Gate console (SHDL Phase 10 software layer).
 * Every value shown comes from /api/shdl/photon-qudit, computed in-request by lib/shdl/photonic.
 * Software BUILT+TESTED (classical simulation) · hardware DESIGNED · quantum mechanism UNVERIFIED.
 * Spectral Check input is operator-entered → fixture-labelled; channel output is SIMULATED.
 * Built for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Atom, Play, Radio, Waves } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"

type Rail = { id: string; nominalNm: number; tolNm: number; origin: string }
type Sym = { k: number; rail: string; lambdaNm: number; phaseDeg: number; slot: number; amplitude: number }
type Info = {
  ok: boolean
  error?: string
  labels: { software: string; hardware: string; mechanism: string; simulation: string; note: string }
  maturity: Record<string, string>
  rails: Rail[]
  toleranceNm: number
  phasesDeg: number[]
  phaseRateHz: number
  crossLockPwmHz: number
  pwmCyclesPerSymbol: number
  alphabet: { d: number; symbols: Sym[]; oam: number[] }
}
type Json = Record<string, unknown>

const RAIL_COLOR: Record<string, string> = { L1: "#8b5cf6", L2: "#22c55e", L3: "#ef4444", L4: "#a1a1aa" }
const GATE_LIST = ["X", "Z", "F", "Fdg", "PHASE", "CSUM", "CZ", "MEASURE"] as const

function Badge({ k, v, tone }: { k: string; v: string; tone: string }) {
  return (
    <span className={`rounded border px-2 py-0.5 font-mono text-[11px] ${tone}`}>
      {k}: {v}
    </span>
  )
}
function Panel({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded border border-white/10 bg-black/40 p-3">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-zinc-200">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  )
}
const Out = ({ v }: { v: Json | null }) => (v ? <pre className="mt-2 max-h-72 overflow-auto rounded bg-zinc-950 p-2 text-[11px] text-zinc-300">{JSON.stringify(v, null, 2)}</pre> : null)
const btn = "inline-flex items-center gap-1 rounded border border-cyan-500/40 px-2 py-1 text-xs text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-40"
const inp = "rounded border border-white/10 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-200"

export default function PhotonQuditPage() {
  const [token, setToken] = useState("") // HUB_API_TOKEN, memory only
  const [info, setInfo] = useState<Info | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // codec
  const [text, setText] = useState("AXIOS")
  const [enc, setEnc] = useState<Json | null>(null)
  const [dec, setDec] = useState<Json | null>(null)
  const [obsJson, setObsJson] = useState("")
  // spectral
  const [rail, setRail] = useState("L2")
  const [obsNm, setObsNm] = useState("520.05")
  const [spec, setSpec] = useState<Json | null>(null)
  // sigil
  const [sigLabel, setSigLabel] = useState("operator-glyph")
  const [sigVec, setSigVec] = useState("")
  const [sig, setSig] = useState<Json | null>(null)
  // channel
  const [sNm, setSNm] = useState("0.05")
  const [sPh, setSPh] = useState("5")
  const [chan, setChan] = useState<Json | null>(null)
  // simulator
  const [d, setD] = useState("4")
  const [n, setN] = useState("2")
  const [ops, setOps] = useState<Array<{ gate: string; q: number; q2?: number }>>([{ gate: "F", q: 0 }, { gate: "CSUM", q: 0, q2: 1 }])
  const [g, setG] = useState("F")
  const [gq, setGq] = useState("0")
  const [gq2, setGq2] = useState("1")
  const [shots, setShots] = useState("1000")
  const [seed, setSeed] = useState("")
  const [sim, setSim] = useState<Json | null>(null)

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/shdl/photon-qudit", { cache: "no-store", headers: headers() })
      const j = (await r.json()) as Info
      if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setInfo(j)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [headers])
  useEffect(() => {
    void load()
  }, [load])

  async function act(body: Json, set: (j: Json) => void) {
    setBusy(true)
    try {
      const r = await fetch("/api/shdl/photon-qudit", { method: "POST", headers: headers(), body: JSON.stringify(body) })
      set((await r.json()) as Json)
    } catch (e) {
      set({ ok: false, error: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  function parseVec(): number[] | null {
    const v = sigVec.split(/[\s,]+/).filter(Boolean).map(Number)
    return v.length && v.every(Number.isFinite) ? v : null
  }

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="Photon-Qudit Gate" />
        <main className="hub-shell-scroll ghost-grid-bg min-h-0 flex-1 space-y-4 overflow-auto p-4">
          <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100/80">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-1">
                <div className="flex flex-wrap gap-2">
                  <Badge k="software" v={info?.labels.software ?? "BUILT+TESTED"} tone="border-emerald-500/40 text-emerald-300" />
                  <Badge k="hardware" v={info?.labels.hardware ?? "DESIGNED"} tone="border-amber-500/40 text-amber-300" />
                  <Badge k="mechanism" v={info?.labels.mechanism ?? "UNVERIFIED"} tone="border-red-500/40 text-red-300" />
                </div>
                <p>
                  Classical software simulation and symbol codec. No optical hardware exists yet and quantum behaviour is not claimed. Spectral
                  Check input is operator-entered (fixture). Channel results are SIMULATED. <Link href="/ops/shdl" className="underline">← SHDL Runtime</Link>
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input type="password" placeholder="HUB_API_TOKEN (memory only)" value={token} onChange={(e) => setToken(e.target.value)} className={`${inp} w-72`} />
            <button className={btn} onClick={() => void load()}>
              Load
            </button>
            {err && <span className="text-xs text-red-300">{err}</span>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="λ rails" icon={<Waves className="h-4 w-4 text-cyan-300" />}>
              {info ? (
                <table className="w-full text-xs">
                  <thead className="text-zinc-500">
                    <tr><th className="text-left">id</th><th className="text-left">nominal</th><th className="text-left">tol</th><th className="text-left">origin</th></tr>
                  </thead>
                  <tbody>
                    {info.rails.map((r) => (
                      <tr key={r.id}>
                        <td><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: RAIL_COLOR[r.id] }} />{r.id}</td>
                        <td className="font-mono">{r.nominalNm} nm</td>
                        <td className="font-mono">±{r.tolNm} nm</td>
                        <td className="text-zinc-500">{r.origin}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <span className="text-xs text-zinc-500">not loaded</span>}
            </Panel>

            <Panel title="φ phase states" icon={<Radio className="h-4 w-4 text-cyan-300" />}>
              {info ? (
                <div className="flex items-center gap-4 text-xs">
                  <svg viewBox="-60 -60 120 120" className="h-28 w-28">
                    <circle r="45" fill="none" stroke="rgba(255,255,255,0.15)" />
                    {info.phasesDeg.map((p) => {
                      const a = (p * Math.PI) / 180
                      return (
                        <g key={p}>
                          <line x1={0} y1={0} x2={45 * Math.cos(a)} y2={-45 * Math.sin(a)} stroke="rgb(34,211,238)" />
                          <text x={55 * Math.cos(a)} y={-55 * Math.sin(a)} fontSize="9" fill="#e4e4e7" textAnchor="middle" dominantBaseline="middle">{p}°</text>
                        </g>
                      )
                    })}
                  </svg>
                  <div className="space-y-1 font-mono">
                    <div>steps: {info.phasesDeg.join(" / ")}°</div>
                    <div>phase rate: {info.phaseRateHz} Hz</div>
                    <div>cross-lock PWM: {info.crossLockPwmHz} Hz ({info.pwmCyclesPerSymbol} cycles/symbol)</div>
                    <div>OAM labels (d=4): {info.alphabet.oam.join(", ")}</div>
                  </div>
                </div>
              ) : <span className="text-xs text-zinc-500">not loaded</span>}
            </Panel>
          </div>

          <Panel title={`Gate alphabet (d = ${info?.alphabet.d ?? "?"})`}>
            {info ? (
              <div className="grid grid-cols-4 gap-1 sm:grid-cols-8">
                {info.alphabet.symbols.map((s) => (
                  <div key={s.k} className="rounded border border-white/10 p-1 text-center font-mono text-[11px]" style={{ borderColor: RAIL_COLOR[s.rail] }}>
                    <div className="text-zinc-200">Q{s.k}</div>
                    <div className="text-zinc-500">{s.lambdaNm}nm · {s.phaseDeg}°</div>
                  </div>
                ))}
              </div>
            ) : <span className="text-xs text-zinc-500">not loaded</span>}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Encode / decode / verify">
              <div className="flex flex-wrap gap-2">
                <input value={text} onChange={(e) => setText(e.target.value)} className={`${inp} flex-1`} />
                <button className={btn} disabled={busy} onClick={() => void act({ action: "encode", text }, (j) => {
                  setEnc(j)
                  const syms = (j.symbols as Sym[] | undefined) ?? []
                  setObsJson(JSON.stringify(syms.map(({ lambdaNm, phaseDeg, slot, amplitude }) => ({ lambdaNm, phaseDeg, slot, amplitude }))))
                })}>Encode</button>
              </div>
              {enc && <div className="mt-1 text-xs text-zinc-400">{String(enc.symbolCount ?? "")} symbols · {String(enc.bytes ?? "")} bytes {enc.error ? `· ${String(enc.error)}` : ""}</div>}
              <textarea value={obsJson} onChange={(e) => setObsJson(e.target.value)} rows={4} placeholder='observations JSON: [{"lambdaNm":520.03,"phaseDeg":91,"slot":0,"amplitude":1}, …]' className={`${inp} mt-2 w-full`} />
              <div className="mt-1 flex gap-2">
                {(["decode", "verify"] as const).map((a) => (
                  <button key={a} className={btn} disabled={busy} onClick={() => {
                    let observations: unknown
                    try { observations = JSON.parse(obsJson) } catch { return setDec({ ok: false, error: "observations must be valid JSON" }) }
                    void act({ action: a, observations }, setDec)
                  }}>{a}</button>
                ))}
              </div>
              {dec && <div className="mt-1 text-xs">verified {String(dec.verifiedCount ?? 0)}/{String(dec.total ?? 0)} · text: <span className="font-mono">{dec.text == null ? "—" : String(dec.text)}</span></div>}
              <Out v={dec} />
            </Panel>

            <Panel title="Spectral Check → C³-L (fixture)">
              <div className="flex flex-wrap items-center gap-2">
                <select value={rail} onChange={(e) => setRail(e.target.value)} className={inp}>
                  {(info?.rails ?? []).map((r) => <option key={r.id} value={r.id}>{r.id} · {r.nominalNm} nm</option>)}
                </select>
                <input value={obsNm} onChange={(e) => setObsNm(e.target.value)} className={`${inp} w-28`} />
                <span className="text-xs text-zinc-500">observed nm (operator-entered)</span>
                <button className={btn} disabled={busy} onClick={() => void act({ action: "spectral", rail, observedNm: Number(obsNm) }, setSpec)}>Check</button>
              </div>
              {spec?.check ? (
                <div className="mt-2 text-xs">
                  <span className="mr-2 rounded border border-zinc-600 px-1 text-zinc-400">FIXTURE</span>
                  Δλ <span className="font-mono">{String((spec.check as Json).deltaNm)}</span> nm →{" "}
                  <span className={(spec.check as Json).status === "accepted" ? "text-emerald-300" : "text-red-300"}>{String((spec.check as Json).status)}</span>
                </div>
              ) : null}
              <Out v={spec} />
            </Panel>

            <Panel title="Sigil → gate symbols">
              <input value={sigLabel} onChange={(e) => setSigLabel(e.target.value)} className={`${inp} w-full`} placeholder="glyph label" />
              <textarea value={sigVec} onChange={(e) => setSigVec(e.target.value)} rows={3} className={`${inp} mt-2 w-full`} placeholder="glyph vector (comma/space separated numbers, e.g. an embedding) — required, nothing is invented" />
              <div className="mt-1 flex gap-2">
                <button className={btn} disabled={busy} onClick={() => {
                  const vector = parseVec()
                  if (!vector) return setSig({ ok: false, error: "enter a numeric vector" })
                  void act({ action: "sigil_encode", label: sigLabel, vector }, setSig)
                }}>Sigil → symbols</button>
                <button className={btn} disabled={busy || !sig?.symbols} onClick={() => {
                  const syms = (sig?.symbols as Sym[] | undefined) ?? []
                  void act({ action: "sigil_decode", observations: syms.map(({ lambdaNm, phaseDeg, slot, amplitude }) => ({ lambdaNm, phaseDeg, slot, amplitude })) }, setSig)
                }}>Symbols → sigil</button>
              </div>
              {sig && <div className="mt-1 text-xs text-zinc-400">{sig.symbolCount ? `${String(sig.symbolCount)} symbols from ${String(sig.packetBytes)} packet bytes` : sig.glyph ? `decoded glyph "${String((sig.glyph as Json).label)}"` : String(sig.error ?? "")}</div>}
              <Out v={sig} />
            </Panel>

            <Panel title="Channel (SIMULATED)">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                σλ <input value={sNm} onChange={(e) => setSNm(e.target.value)} className={`${inp} w-20`} /> nm
                σφ <input value={sPh} onChange={(e) => setSPh(e.target.value)} className={`${inp} w-20`} />°
                <button className={btn} disabled={busy} onClick={() => void act({ action: "channel", sigmaNm: Number(sNm), sigmaPhaseDeg: Number(sPh), trials: 4000 }, setChan)}>Run SER</button>
              </div>
              {chan?.ser ? <div className="mt-1 text-xs">SIMULATED SER <span className="font-mono">{Number((chan.ser as Json).ser).toFixed(4)}</span> over {String((chan.ser as Json).trials)} trials · unverified {String((chan.ser as Json).unverified)}</div> : chan ? <div className="text-xs text-red-300">{String(chan.error)}</div> : null}
            </Panel>
          </div>

          <Panel title="Qudit simulator (classical)" icon={<Atom className="h-4 w-4 text-cyan-300" />}>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              d <input value={d} onChange={(e) => setD(e.target.value)} className={`${inp} w-14`} />
              n <input value={n} onChange={(e) => setN(e.target.value)} className={`${inp} w-14`} />
              shots <input value={shots} onChange={(e) => setShots(e.target.value)} className={`${inp} w-20`} />
              seed <input value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="CSPRNG" className={`${inp} w-20`} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <select value={g} onChange={(e) => setG(e.target.value)} className={inp}>{GATE_LIST.map((x) => <option key={x}>{x}</option>)}</select>
              q <input value={gq} onChange={(e) => setGq(e.target.value)} className={`${inp} w-12`} />
              {(g === "CSUM" || g === "CZ") && <>q2 <input value={gq2} onChange={(e) => setGq2(e.target.value)} className={`${inp} w-12`} /></>}
              <button className={btn} onClick={() => setOps([...ops, g === "CSUM" || g === "CZ" ? { gate: g, q: Number(gq), q2: Number(gq2) } : { gate: g, q: Number(gq) }])}>+ op</button>
              <button className={btn} onClick={() => setOps([])}>clear</button>
              <span className="font-mono text-zinc-400">{ops.map((o) => `${o.gate}(${o.q}${o.q2 !== undefined ? "," + o.q2 : ""})`).join(" → ") || "∅"}</span>
              {g === "PHASE" && <span className="text-amber-300">PHASE needs phasesDeg — use the API directly</span>}
            </div>
            <button className={`${btn} mt-2`} disabled={busy} onClick={() => void act({ action: "simulate", d: Number(d), n: Number(n), ops, shots: Number(shots), ...(seed ? { seed: Number(seed) } : {}) }, setSim)}>
              <Play className="h-3 w-3" /> Run
            </button>
            {sim?.nonzero ? (
              <div className="mt-2 space-y-1 text-xs">
                <div className="text-zinc-500">{String(sim.label)}</div>
                {(sim.nonzero as Array<{ idx: number; digits: number[]; p: number }>).slice(0, 64).map((b) => (
                  <div key={b.idx} className="flex items-center gap-2 font-mono">
                    <span className="w-24">|{b.digits.join(",")}⟩</span>
                    <div className="h-2 rounded bg-cyan-400/70" style={{ width: `${Math.max(1, b.p * 300)}px` }} />
                    <span>{b.p.toFixed(4)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <Out v={sim} />
          </Panel>

          <p className="text-[11px] text-zinc-600">Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. HOLD_VYRNA_UNSYNC · lattice_sync: false.</p>
        </main>
      </div>
    </div>
  )
}
