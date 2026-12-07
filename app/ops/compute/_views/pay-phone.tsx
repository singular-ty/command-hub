"use client"

/**
 * Compute · Pay · Phone (G18, 2026-11-29) — remote GPU pods behind the spend cap, the local Monero
 * wallet with per-payment approval, and phone/SMS privacy with the consent/TCPA guard.
 * Every panel shows the real backend state: not_configured until its env keys are set.
 * Hub token is attached by HubAuthFetch.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any

const panel = "border border-white/10 bg-black/70 rounded-md p-4 space-y-3"
const h2 = "text-sm font-semibold tracking-widest uppercase text-white/80"
const mono = "font-mono text-xs text-white/70"
const btn = "px-2 py-1 text-xs border border-white/20 rounded hover:bg-white/10 disabled:opacity-40"
const input = "bg-black border border-white/20 rounded px-2 py-1 text-xs font-mono text-white/90"

function Pill({ s }: { s: string }) {
  const tone = s === "ready" || s === "approved" || s === "sent" ? "text-emerald-400 border-emerald-500/40" : s === "not_configured" || s === "pending" ? "text-amber-300 border-amber-500/40" : "text-rose-400 border-rose-500/40"
  return <span className={`px-1.5 py-0.5 border rounded text-[10px] uppercase ${tone}`}>{s}</span>
}

async function post(url: string, body: Json) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  return r.json()
}

function PodsPanel() {
  const [st, setSt] = useState<Json>(null)
  const [prov, setProv] = useState("vast")
  const [gpu, setGpu] = useState("")
  const [offers, setOffers] = useState<Json[]>([])
  const [hours, setHours] = useState("1")
  const [msg, setMsg] = useState("")
  const load = useCallback(async () => setSt(await (await fetch("/api/pods")).json()), [])
  useEffect(() => {
    load()
  }, [load])
  const search = async () => {
    setMsg("searching…")
    const r = await post("/api/pods", { action: "offers", provider: prov, gpu: gpu || undefined })
    setOffers(r.data || [])
    setMsg(r.ok ? `${(r.data || []).length} live offers` : `${r.status}: ${r.error}`)
  }
  const create = async (o: Json) => {
    if (!confirm(`Create ${o.gpu} on ${prov} at $${o.usdPerHour}/h for max ${hours} h (reserve $${(o.usdPerHour * Number(hours)).toFixed(2)})?`)) return
    const r = await post("/api/pods", { action: "create", provider: prov, offerId: o.offerId, usdPerHour: o.usdPerHour, maxHours: Number(hours), label: "hub-pod" })
    setMsg(r.ok ? `created ${r.data.podId}` : `${r.status}: ${r.error}`)
    load()
  }
  const destroy = async (e: Json) => {
    const r = await post("/api/pods", { action: "destroy", provider: e.provider, podId: e.podId })
    setMsg(r.ok ? `destroyed ${e.podId}` : `${r.status}: ${r.error}`)
    load()
  }
  return (
    <section className={panel}>
      <h2 className={h2}>Remote GPU pods</h2>
      {st && (
        <>
          <div className={mono}>
            spend gate: <Pill s={st.gate?.approved ? "approved" : "free_only"} /> {st.gate?.reason} · committed ${st.committedUsd?.toFixed?.(2)}
          </div>
          <div className="grid md:grid-cols-3 gap-2">
            {st.providers?.map((p: Json) => (
              <div key={p.id} className="border border-white/10 rounded p-2 space-y-1">
                <div className="flex items-center justify-between text-xs text-white/90">
                  {p.label} <Pill s={p.state} />
                </div>
                <div className={mono}>key {p.keyEnv}: {p.keyPresent ? "set" : "missing"}{p.balanceUsd != null ? ` · balance $${p.balanceUsd}` : ""}</div>
                <div className="text-[11px] text-white/50">{p.error || p.note}</div>
              </div>
            ))}
          </div>
          <div className={mono}>tunnel-only: {st.policy?.tunnelOnly}</div>
        </>
      )}
      <div className="flex flex-wrap gap-2 items-center">
        <select className={input} value={prov} onChange={(e) => setProv(e.target.value)}>
          <option value="vast">vast</option>
          <option value="runpod">runpod</option>
          <option value="akash">akash</option>
        </select>
        <input className={input} placeholder="gpu filter (RTX 4090, H100…)" value={gpu} onChange={(e) => setGpu(e.target.value)} />
        <button className={btn} onClick={search}>Live offers</button>
        <label className={mono}>max hours <input className={`${input} w-14`} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
        <button className={btn} onClick={load}>Refresh</button>
      </div>
      {msg && <div className={mono}>{msg}</div>}
      {offers.length > 0 && (
        <table className="w-full text-xs font-mono">
          <thead className="text-white/50"><tr><th className="text-left">GPU</th><th>VRAM</th><th>n</th><th>$/h</th><th>kind</th><th>where</th><th /></tr></thead>
          <tbody>
            {offers.slice(0, 12).map((o) => (
              <tr key={o.offerId} className="border-t border-white/5">
                <td>{o.gpu}</td><td className="text-center">{o.vramGb ?? "?"}</td><td className="text-center">{o.count}</td><td className="text-center">{o.usdPerHour}</td><td className="text-center">{o.kind}</td><td className="text-center">{o.location ?? ""}</td>
                <td><button className={btn} onClick={() => create(o)}>Create</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {st?.open?.length > 0 && (
        <div className="space-y-1">
          <div className={h2}>Open pods</div>
          {st.open.map((e: Json) => (
            <div key={e.podId} className={`${mono} flex gap-2 items-center`}>
              {e.provider}:{e.podId} ${e.usdPerHour}/h · reaped at {e.deadline} <button className={btn} onClick={() => destroy(e)}>Destroy</button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function WalletPanel() {
  const [st, setSt] = useState<Json>(null)
  const [req, setReq] = useState({ address: "", amountXmr: "", vendor: "", memo: "" })
  const [typed, setTyped] = useState<Record<string, { amountXmr: string; addressTail: string }>>({})
  const [msg, setMsg] = useState("")
  const load = useCallback(async () => setSt(await (await fetch("/api/xmr")).json()), [])
  useEffect(() => {
    load()
  }, [load])
  const receive = async () => {
    const r = await post("/api/xmr", { action: "receive", label: req.vendor || "hub" })
    setMsg(r.ok ? `receive (fresh subaddress): ${r.result.address}` : `${r.status}: ${r.error}`)
  }
  const request = async () => {
    const r = await post("/api/xmr", { action: "request", ...req })
    setMsg(r.ok ? `pending ${r.payment.id} — approve below` : r.error)
    load()
  }
  const approve = async (id: string) => {
    const r = await post("/api/xmr", { action: "approve", id, ...(typed[id] || { amountXmr: "", addressTail: "" }) })
    setMsg(r.ok ? `sent tx ${r.payment.txHash}` : r.error)
    load()
  }
  const reject = async (id: string) => {
    await post("/api/xmr", { action: "reject", id })
    load()
  }
  const w = st?.wallet
  return (
    <section className={panel}>
      <h2 className={h2}>Monero wallet (local monero-wallet-rpc)</h2>
      {w && (
        <div className={mono}>
          <Pill s={w.state} /> {w.error ? ` ${w.error}` : ` balance ${w.balanceXmr} XMR (unlocked ${w.unlockedXmr})`} · send caps: per-payment {w.caps?.perTxXmr} / day {w.caps?.dailyXmr} XMR {w.caps?.sendEnabled ? "" : "(sending disabled)"}
        </div>
      )}
      <div className="grid md:grid-cols-4 gap-2">
        <input className={input} placeholder="destination address" value={req.address} onChange={(e) => setReq({ ...req, address: e.target.value })} />
        <input className={input} placeholder="amount XMR" value={req.amountXmr} onChange={(e) => setReq({ ...req, amountXmr: e.target.value })} />
        <input className={input} placeholder="vendor" value={req.vendor} onChange={(e) => setReq({ ...req, vendor: e.target.value })} />
        <input className={input} placeholder="memo" value={req.memo} onChange={(e) => setReq({ ...req, memo: e.target.value })} />
      </div>
      <div className="flex gap-2">
        <button className={btn} onClick={request}>Request payment</button>
        <button className={btn} onClick={receive}>New receive address</button>
        <button className={btn} onClick={load}>Refresh</button>
      </div>
      {msg && <div className={`${mono} break-all`}>{msg}</div>}
      {st?.payments?.map((p: Json) => (
        <div key={p.id} className={`${mono} border-t border-white/5 pt-1 space-y-1`}>
          <div><Pill s={p.state} /> {p.amountXmr} XMR → …{p.address.slice(-10)} · {p.vendor} {p.txHash ? `· tx ${p.txHash}` : ""} {p.error ? `· ${p.error}` : ""}</div>
          {p.state === "pending" && (
            <div className="flex gap-2 items-center">
              <span>approve by re-typing:</span>
              <input className={`${input} w-28`} placeholder="amount" onChange={(e) => setTyped({ ...typed, [p.id]: { ...(typed[p.id] || { addressTail: "" }), amountXmr: e.target.value } })} />
              <input className={`${input} w-24`} placeholder="last 6 of address" onChange={(e) => setTyped({ ...typed, [p.id]: { ...(typed[p.id] || { amountXmr: "" }), addressTail: e.target.value } })} />
              <button className={btn} onClick={() => approve(p.id)}>Approve &amp; send</button>
              <button className={btn} onClick={() => reject(p.id)}>Reject</button>
            </div>
          )}
        </div>
      ))}
      <details>
        <summary className="text-xs text-white/60 cursor-pointer">Who takes XMR / crypto ({st?.vendors?.length ?? 0})</summary>
        <table className="w-full text-[11px] font-mono mt-2">
          <thead className="text-white/50"><tr><th className="text-left">vendor</th><th>XMR</th><th className="text-left">crypto</th><th className="text-left">KYC</th></tr></thead>
          <tbody>
            {st?.vendors?.map((v: Json) => (
              <tr key={v.vendor} className="border-t border-white/5"><td><a className="underline" href={v.source.split(" ")[0]} target="_blank" rel="noreferrer">{v.vendor}</a></td><td className="text-center">{v.xmr}</td><td>{v.crypto}</td><td>{v.kyc}</td></tr>
            ))}
          </tbody>
        </table>
        <ul className="text-[11px] text-white/50 list-disc pl-4 mt-2">{st?.swapNotes?.map((n: string) => <li key={n}>{n}</li>)}</ul>
      </details>
    </section>
  )
}

function PhonePanel() {
  const [st, setSt] = useState<Json>(null)
  const [c, setC] = useState({ number: "", timezone: "America/Los_Angeles", method: "", written: false, marketing: false })
  const [sms, setSms] = useState({ to: "", body: "" })
  const [msg, setMsg] = useState("")
  const load = useCallback(async () => setSt(await (await fetch("/api/phone-privacy")).json()), [])
  useEffect(() => {
    load()
  }, [load])
  const consent = async () => {
    const r = await post("/api/phone-privacy", { action: "consent", number: c.number, timezone: c.timezone, method: c.method, written: c.written, kinds: c.marketing ? ["informational", "marketing"] : ["informational"] })
    setMsg(r.ok ? `consent recorded for ${r.record.number}` : r.error)
    load()
  }
  const send = async () => {
    const r = await post("/api/phone-privacy", { action: "send", to: sms.to, body: sms.body, kind: "informational" })
    setMsg(r.ok ? `sent: ${r.text}` : `${r.status}: ${(r.reasons || []).join("; ")}`)
    load()
  }
  const poll = async () => {
    const r = await post("/api/phone-privacy", { action: "poll" })
    setMsg(r.ok ? `received ${r.received}` : r.error)
    load()
  }
  return (
    <section className={panel}>
      <h2 className={h2}>Phone / SMS privacy</h2>
      {st && (
        <>
          <div className={mono}>
            Silent.link eSIM: <Pill s={st.silentLink?.state} /> {st.silentLink?.order ? `${st.silentLink.order.plan} · ${st.silentLink.order.msisdn} · balance ${st.silentLink.order.balance} · expires ${st.silentLink.order.expiry}` : st.silentLink?.note || st.silentLink?.error}
          </div>
          <div className={mono}>JMP.chat SMS for hub AI: <Pill s={st.jmp?.configured ? "ready" : "not_configured"} /> · voice: {st.jmp?.voice} · outbound today {st.outboundToday}</div>
          <table className="w-full text-[11px] font-mono">
            <thead className="text-white/50"><tr><th className="text-left">provider</th><th>SMS in/out</th><th>voice in/out</th><th className="text-left">API</th><th className="text-left">pay</th></tr></thead>
            <tbody>
              {st.providers?.map((p: Json) => (
                <tr key={p.id} className="border-t border-white/5"><td>{p.name}</td><td className="text-center">{p.smsIn ? "✓" : "✗"}/{p.smsOut ? "✓" : "✗"}</td><td className="text-center">{p.voiceIn ? "✓" : "✗"}/{p.voiceOut ? "✓" : "✗"}</td><td>{p.api}</td><td>{p.pay}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="grid md:grid-cols-5 gap-2 items-center">
        <input className={input} placeholder="recipient +1…" value={c.number} onChange={(e) => setC({ ...c, number: e.target.value })} />
        <input className={input} placeholder="IANA timezone" value={c.timezone} onChange={(e) => setC({ ...c, timezone: e.target.value })} />
        <input className={input} placeholder="how they consented" value={c.method} onChange={(e) => setC({ ...c, method: e.target.value })} />
        <label className={mono}><input type="checkbox" checked={c.written} onChange={(e) => setC({ ...c, written: e.target.checked })} /> written</label>
        <button className={btn} onClick={consent}>Record consent</button>
      </div>
      <div className="flex gap-2">
        <input className={input} placeholder="to +1…" value={sms.to} onChange={(e) => setSms({ ...sms, to: e.target.value })} />
        <input className={`${input} flex-1`} placeholder="message (disclosure + STOP line added)" value={sms.body} onChange={(e) => setSms({ ...sms, body: e.target.value })} />
        <button className={btn} onClick={send}>Send SMS</button>
        <button className={btn} onClick={poll}>Check inbox</button>
      </div>
      {msg && <div className={`${mono} break-all`}>{msg}</div>}
      {st?.consents?.length > 0 && <div className={mono}>consents: {st.consents.map((x: Json) => `${x.number}${x.revokedAt ? " (opted out)" : ""}`).join(", ")}</div>}
      {st?.inbox?.length > 0 && <div className={mono}>inbox: {st.inbox.map((m: Json) => `${m.from}: ${m.body}${m.stop ? " [STOP]" : ""}`).join(" | ")}</div>}
      <div className="grid md:grid-cols-2 gap-3">
        <ul className="text-[11px] text-amber-200/70 list-disc pl-4">{st?.privacyLimits?.map((n: string) => <li key={n}>{n}</li>)}</ul>
        <ul className="text-[11px] text-rose-200/70 list-disc pl-4">{st?.legalLimits?.map((n: string) => <li key={n}>{n}</li>)}</ul>
      </div>
    </section>
  )
}

export default function ComputePayPhonePage() {
  return (
    <div className="p-4 space-y-4 max-w-6xl mx-auto">
      <h1 className="text-lg font-semibold tracking-widest text-white">Compute · Pay · Phone</h1>
      <p className="text-xs text-white/50">Real backends only. Each panel says not_configured until its keys are set in the server env (never in git). Docs: docs/COMPUTE_PAY_PHONE.md</p>
      <PodsPanel />
      <WalletPanel />
      <PhonePanel />
    </div>
  )
}
