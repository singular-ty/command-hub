"use client"

/**
 * Phone · Voice console. Every number shown comes from /api/phone-suite (computed or configured);
 * missing pieces are labelled PLANNED / not configured — nothing is simulated.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { loadToken, saveToken } from "@/components/companion/client"

type Any = Record<string, any>

const box = "rounded border border-white/10 bg-white/[0.03] p-4"
const h2 = "mb-2 text-sm font-semibold uppercase tracking-wide text-cyan-300"
const pill = (ok: boolean | string) =>
  `inline-block rounded px-2 py-0.5 text-xs ${ok === true || ok === "ready" ? "bg-emerald-900/60 text-emerald-200" : ok === "partial" ? "bg-amber-900/60 text-amber-200" : "bg-zinc-800 text-zinc-300"}`

export function PhoneVoiceConsole() {
  const [token, setToken] = useState("")
  const [d, setD] = useState<Any | null>(null)
  const [err, setErr] = useState("")
  const [out, setOut] = useState<Any | null>(null)
  const [to, setTo] = useState("")
  const [tz, setTz] = useState("America/Los_Angeles")
  const [purpose, setPurpose] = useState("test call from the hub companion")
  const [sms, setSms] = useState("")
  const [pending, setPending] = useState<Any | null>(null)
  const [vendor, setVendor] = useState("Silent.link (eSIM)")
  const [usd, setUsd] = useState("9")

  useEffect(() => setToken(loadToken() || ""), [])
  const api = useCallback(
    async (body?: Any) => {
      const r = await fetch("/api/phone-suite", {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
      const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))
      return j as Any
    },
    [token],
  )
  const refresh = useCallback(async () => {
    if (!token) return
    const j = await api()
    if (j.ok === false) setErr(j.error || "error")
    else {
      setErr("")
      setD(j)
    }
  }, [api, token])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const act = async (body: Any) => {
    const j = await api(body)
    setOut(j)
    if (body.action === "prepare" && j.ok) setPending({ ...body, confirmToken: j.confirmToken, expiresAt: j.expiresAt })
    if (body.action === "call" || body.action === "sms") setPending(null)
    void refresh()
  }

  return (
    <div className="space-y-4 text-sm">
      <section className={box}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-zinc-400">Hub token</span>
          <input className="w-80 rounded bg-black/60 px-2 py-1" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
          <button className="rounded bg-cyan-800 px-3 py-1" onClick={() => { saveToken(token); void refresh() }}>Load</button>
          {err && <span className="text-red-400">{err}</span>}
        </div>
      </section>

      {d && (
        <>
          <section id="addins" className={box}>
            <h2 className={h2}>Marketplace add-ins</h2>
            <div className="grid gap-2 md:grid-cols-2">
              {d.addins.map((a: Any) => (
                <div key={a.id} className="rounded border border-white/10 p-3">
                  <div className="flex items-center justify-between"><b>{a.name}</b><span className={pill(a.status)}>{a.status}</span></div>
                  <ul className="mt-1 text-xs text-zinc-400">{a.checks.map((c: Any) => <li key={c.name}>{c.ok ? "✓" : "·"} {c.name}{c.detail ? ` — ${c.detail}` : ""}</li>)}</ul>
                  <code className="mt-1 block text-xs text-cyan-200">{a.install}</code>
                </div>
              ))}
            </div>
          </section>

          <section id="line" className={box}>
            <h2 className={h2}>AI phone line</h2>
            <p className="text-xs text-zinc-400">Voice: <span className={pill(d.line.voice)}>{d.line.voice ? "configured" : "not configured"}</span> SMS: <span className={pill(d.line.sms)}>{d.line.sms ? "enabled" : "off"}</span> {d.line.missing.length > 0 && `missing: ${d.line.missing.join(", ")}`}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input className="rounded bg-black/60 px-2 py-1" placeholder="+1… (your phone)" value={to} onChange={(e) => setTo(e.target.value)} />
              <input className="rounded bg-black/60 px-2 py-1" value={tz} onChange={(e) => setTz(e.target.value)} />
              <button className="rounded bg-zinc-700 px-3 py-1" onClick={() => act({ action: "consent", number: to, timezone: tz, method: "operator-entered (own number)" })}>Record consent</button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <input className="w-72 rounded bg-black/60 px-2 py-1" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
              <button className="rounded bg-cyan-800 px-3 py-1" onClick={() => act({ action: "prepare", channel: "voice", to, purpose })}>Prepare AI call</button>
              <input className="w-72 rounded bg-black/60 px-2 py-1" placeholder="text body (no codes/keys)" value={sms} onChange={(e) => setSms(e.target.value)} />
              <button className="rounded bg-cyan-800 px-3 py-1" onClick={() => act({ action: "prepare", channel: "sms", to, purpose: sms })}>Prepare SMS</button>
            </div>
            {pending && (
              <div className="mt-2 rounded border border-amber-500/40 p-2 text-xs">
                Confirm {pending.channel} to {pending.to} before {pending.expiresAt}:{" "}
                <button className="rounded bg-amber-700 px-2 py-0.5" onClick={() => act(pending.channel === "voice" ? { action: "call", to: pending.to, purpose: pending.purpose, confirmToken: pending.confirmToken } : { action: "sms", to: pending.to, body: pending.purpose, confirmToken: pending.confirmToken })}>Confirm</button>{" "}
                <button className="rounded bg-zinc-700 px-2 py-0.5" onClick={() => setPending(null)}>Cancel</button>
              </div>
            )}
            {out && <pre className="mt-2 max-h-48 overflow-auto rounded bg-black/60 p-2 text-xs">{JSON.stringify(out, null, 2)}</pre>}
            <h3 className="mt-3 text-xs font-semibold text-zinc-300">Callers (memory)</h3>
            <ul className="text-xs text-zinc-400">{d.callers.length === 0 ? <li>none yet</li> : d.callers.map((c: Any) => <li key={c.number}>{c.number} · {c.isOperator ? "operator" : "caller"} · remember={c.remember} · turns {c.turnCount} · prosody baseline n={c.baselineN} <button className="ml-1 underline" onClick={() => act({ action: "forget", number: c.number })}>forget</button></li>)}</ul>
          </section>

          <section id="voice" className={box}>
            <h2 className={h2}>Voice pipeline</h2>
            <p className="text-xs">STT (faster-whisper): <span className={pill(d.stt.state)}>{d.stt.state}</span> TTS (ElevenLabs): <span className={pill(d.tts.configured)}>{d.tts.state}</span></p>
            <p className="mt-1 text-xs text-zinc-400">Tone tuning samples: {d.tuning.samples}. Rewards are measured caller-arousal changes + your ratings (not felt emotion).</p>
            <table className="mt-1 text-xs"><tbody>{d.tuning.table.map((r: Any) => <tr key={r.label}><td className="pr-3 text-zinc-300">{r.label}</td><td>{r.arms.map((a: Any) => `${a.arm}: n=${a.n} μ=${a.meanReward}`).join(" · ")}</td></tr>)}</tbody></table>
            <div className="mt-1 flex flex-wrap gap-1 text-xs">Rate a voice preset for "neutral": {d.tuning.arms.map((a: Any) => [1, 3, 5].map((s) => <button key={a.id + s} className="rounded bg-zinc-800 px-1" onClick={() => act({ action: "rate", label: "neutral", arm: a.id, stars: s })}>{a.id} {s}★</button>))}</div>
          </section>

          <section id="defense" className={box}>
            <h2 className={h2}>Telecom defense (defensive only)</h2>
            <ul className="text-xs">{d.alerts.length === 0 ? <li className="text-zinc-400">no alerts</li> : d.alerts.map((a: Any) => <li key={a.id}><span className={pill(a.severity === "low")}>{a.severity}</span> {a.at.slice(0, 16)} {a.kind} {a.number} — {a.detail}</li>)}</ul>
            <details className="mt-2"><summary className="cursor-pointer text-xs text-zinc-300">Threat model ({d.threatModel.length})</summary>
              {d.threatModel.map((t: Any) => <div key={t.threat} className="mt-2 text-xs"><b>{t.threat}</b><p className="text-zinc-400">How: {t.how}</p><p className="text-zinc-400">Exposure: {t.exposure}</p><p className="text-emerald-300">Mitigation: {t.mitigation}</p></div>)}
            </details>
          </section>

          <section id="esim" className={box}>
            <h2 className={h2}>eSIM feasibility</h2>
            <p className="text-xs">{d.esim.summary}</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-zinc-400">{d.esim.makeItWork.map((s: string) => <li key={s}>{s}</li>)}</ul>
          </section>

          <section id="pay" className={box}>
            <h2 className={h2}>Pay a vendor (XMR direct → swap → pay)</h2>
            <div className="flex flex-wrap gap-2">
              <select className="rounded bg-black/60 px-2 py-1" value={vendor} onChange={(e) => setVendor(e.target.value)}>{d.vendors.map((v: Any) => <option key={v.vendor}>{v.vendor}</option>)}</select>
              <input className="w-24 rounded bg-black/60 px-2 py-1" value={usd} onChange={(e) => setUsd(e.target.value)} />
              <button className="rounded bg-cyan-800 px-3 py-1" onClick={() => act({ action: "checkout", vendor, invoiceUsd: Number(usd) })}>Plan</button>
            </div>
          </section>

          <section id="plan" className={box}>
            <h2 className={h2}>Accounts &amp; funding</h2>
            <p className="text-xs">{d.funding.testSpendUsd}</p>
            <ul className="list-disc pl-5 text-xs text-zinc-400">{d.funding.detail.map((s: string) => <li key={s}>{s}</li>)}</ul>
            <table className="mt-2 w-full text-xs"><thead><tr className="text-left text-zinc-300"><th>#</th><th>Account</th><th>Cost</th><th>XMR</th><th>Env</th></tr></thead>
              <tbody>{d.accountPlan.map((a: Any) => <tr key={a.order} className="align-top"><td>{a.order}</td><td>{a.account} <span className="text-zinc-500">({a.needed})</span></td><td>{a.cost}</td><td>{a.acceptsXmr}</td><td>{a.envVars.map((k: string) => { const set = Object.values(d.env).some((g: any) => g[k]); return <div key={k} className={set ? "text-emerald-300" : "text-zinc-500"}>{set ? "✓" : "·"} {k}</div> })}</td></tr>)}</tbody></table>
            <details className="mt-2"><summary className="cursor-pointer text-xs text-zinc-300">Provider comparison</summary>
              {d.telephony.map((t: Any) => <div key={t.id} className="mt-2 text-xs"><b>{t.name}</b> — {t.monthly}; {t.usage}<p className="text-zinc-400">{t.verdict}</p></div>)}
            </details>
          </section>
        </>
      )}
    </div>
  )
}
