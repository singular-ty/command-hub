"use client"

/**
 * Cerberus Sentinel panel — live status, containment timeline, Heimdall feed, referral export.
 * Empty state when no run exists (zero fake/mock data). Mutations of enforcement are never done here.
 */
import { useCallback, useEffect, useState } from "react"
import {
  Shield,
  RefreshCw,
  Lock,
  Scale,
  Download,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Radio,
} from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"

type Chain = { ok: boolean; entries: number; problems: string[] }
type Run = {
  runId: string
  createdUtc: string | null
  enforcement: string | null
  alerts: number
  alertRules: string[]
  actionsExecuted: number
  framesCaptured: number | null
  allChecksPass: boolean | null
  checks: Record<string, boolean>
  ledger: Chain
  referral: { ok: boolean; problems: string[]; attachments: number; packetId?: string } | null
}
type Timeline = {
  seq: number
  ts: string
  kind: string
  op: string | null
  target: string | null
  decision: string | null
  signer: string | null
  backend: string | null
  detectToContainMs: number | null
  reason: string | null
}
type Alert = { alertId: string; ts: string; rule: string; severity: string; attack: string; srcIp: string; dstPort: number; evidence: string }
type FeedEntry = Record<string, unknown>

export default function CerberusPage() {
  const [token, setToken] = useState("")
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState<{ runs: Run[]; latest: Run | null; feed: { verify: Chain; total: number; entries: FeedEntry[] }; hackBack: string } | null>(null)
  const [selected, setSelected] = useState<string>("")
  const [detail, setDetail] = useState<{ summary: Run; timeline: Timeline[]; alerts: Alert[]; alertsChain: Chain } | null>(null)
  const [err, setErr] = useState<string>("")
  const [msg, setMsg] = useState("")
  const [sev, setSev] = useState("info")

  const headers = useCallback(() => {
    const h: Record<string, string> = { "Content-Type": "application/json" }
    if (token) h.Authorization = `Bearer ${token}`
    return h
  }, [token])

  const load = useCallback(async () => {
    setLoading(true)
    setErr("")
    try {
      const d = await fetch("/api/offsec/cerberus?view=status&limit=50", { headers: headers() }).then((r) => r.json())
      if (!d?.ok) {
        setErr(d?.error || `HTTP ${d?.status || "error"}`)
        setStatus(null)
        return
      }
      setStatus(d)
      if (!selected && d.latest?.runId) setSelected(d.latest.runId)
    } catch (e) {
      setErr(String(e))
    } finally {
      setLoading(false)
    }
  }, [headers, selected])

  const loadDetail = useCallback(
    async (runId: string) => {
      if (!runId) {
        setDetail(null)
        return
      }
      const d = await fetch(`/api/offsec/cerberus?view=run&runId=${encodeURIComponent(runId)}`, { headers: headers() }).then((r) => r.json())
      if (d?.ok) setDetail(d)
      else setDetail(null)
    },
    [headers],
  )

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    void loadDetail(selected)
  }, [selected, loadDetail])

  const pushFeed = async () => {
    const r = await fetch("/api/offsec/cerberus", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "push_feed", severity: sev, message: msg }),
    }).then((x) => x.json())
    if (r.ok) {
      setMsg("")
      void load()
    } else setErr(r.reason || r.error || "push failed")
  }

  const ingest = async (runId: string) => {
    const r = await fetch("/api/offsec/cerberus", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ action: "ingest_run", runId }),
    }).then((x) => x.json())
    if (r.ok) void load()
    else setErr(r.error || "ingest failed")
  }

  const downloadReferral = async (runId: string) => {
    const r = await fetch(`/api/offsec/cerberus?view=referral&runId=${encodeURIComponent(runId)}`, { headers: headers() }).then((x) => x.json())
    if (!r.ok) {
      setErr(r.error || "export failed")
      return
    }
    const blob = new Blob([JSON.stringify(r.packet, null, 2)], { type: "application/json" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = `cerberus-referral-${runId}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const Ok = ({ ok }: { ok: boolean | null | undefined }) =>
    ok === true ? <CheckCircle2 size={12} className="text-emerald-400" /> : ok === false ? <XCircle size={12} className="text-rose-400" /> : <span className="text-[color:var(--ghost-faint)]">—</span>

  return (
    <SuiteShell
      title="OFFSEC // CERBERUS SENTINEL"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/offsec" label="Arsenal" />
          <SuiteNavLink href="/offsec/deception" label="Deception" />
          <SuiteNavLink href="/offsec/engagements" label="Engagements" />
          <SuiteNavLink href="/offsec/cerberus" label="Cerberus" />
        </>
      }
    >
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="ghost-glass ghost-brackets rounded-[2px] p-4">
          <div className="flex items-center gap-2 font-mono text-sm uppercase tracking-[0.14em] text-[color:var(--ghost-ink)]">
            <Shield size={15} /> Cerberus Sentinel — detect → mirror isolate → contain → seal &amp; refer
          </div>
          <p className="mt-1 text-[12px] text-[color:var(--ghost-dim)]">
            Real-time defensive containment on our own lab systems. Kernel nftables (or userspace RST/steer) inside an
            isolated netns, strict AXA1 attestation (AXIOS/HEIMDALL), engagement ladder, hash-chained ledgers, and a
            DOJ/DHS/IC3-ready referral packet.{" "}
            <span className="text-[color:var(--ghost-ink)]">Hack-back is permanently disabled</span> (18 U.S.C. § 1030).
            This panel reads and verifies on-disk runs — it never mutates enforcement.
          </p>
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[color:var(--ghost-dim)]">
            <Scale size={12} />
            <span>{status?.hackBack || "Hack-back: permanently disabled (18 U.S.C. § 1030)."}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="ghost-label">Hub token (SECURE_MODE)</span>
            <input
              className="ghost-input font-mono"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="HUB_API_TOKEN"
            />
          </label>
          <button type="button" className="ghost-btn" onClick={() => void load()}>
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          {err && <span className="font-mono text-[11px] text-rose-400">{err}</span>}
        </div>

        {!status?.runs?.length && !loading && (
          <div className="ghost-glass rounded-[2px] p-6 text-center text-[12px] text-[color:var(--ghost-dim)]" data-testid="cerberus-empty">
            <Lock size={16} className="mx-auto mb-2 text-[color:var(--ghost-faint)]" />
            No Cerberus runs on disk. Produce one with
            <code className="mx-1 text-[color:var(--ghost-ink)]">
              python3 scripts/offsec-lab/sentinel.py --operator &lt;you&gt; selftest --out &lt;dir&gt; --hub-root .
            </code>
            Zero mock data is shown here.
          </div>
        )}

        {!!status?.runs?.length && (
          <section>
            <h2 className="mb-2 font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">Runs</h2>
            <div className="space-y-2">
              {status.runs.map((r) => (
                <button
                  key={r.runId}
                  type="button"
                  data-testid={`cerberus-run-${r.runId}`}
                  onClick={() => setSelected(r.runId)}
                  className={`ghost-glass ghost-brackets flex w-full items-center justify-between gap-3 rounded-[2px] p-3 text-left ${selected === r.runId ? "ring-1 ring-[color:var(--ghost-ink)]" : ""}`}
                >
                  <div>
                    <div className="font-mono text-[12px] text-[color:var(--ghost-ink)]">{r.runId}</div>
                    <div className="text-[10px] text-[color:var(--ghost-dim)]">
                      {r.createdUtc || "—"} · {r.enforcement || "?"} · {r.alerts} alerts · {r.actionsExecuted} actions ·{" "}
                      {r.framesCaptured ?? "?"} frames
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-[10px]">
                    <span className="inline-flex items-center gap-1">
                      <Ok ok={r.ledger.ok} /> ledger
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Ok ok={r.referral?.ok ?? null} /> referral
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Ok ok={r.allChecksPass} /> checks
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {detail && (
          <section className="space-y-3" data-testid="cerberus-detail">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">Containment timeline</h2>
              <button type="button" className="ghost-btn" onClick={() => void ingest(detail.summary.runId)}>
                <Radio size={12} /> Ingest Heimdall feed
              </button>
              <button type="button" className="ghost-btn" onClick={() => void downloadReferral(detail.summary.runId)} disabled={!detail.summary.referral?.ok}>
                <Download size={12} /> Export verified referral
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full font-mono text-[10px]">
                <thead className="text-[color:var(--ghost-dim)]">
                  <tr>
                    <th className="px-1 text-left">#</th>
                    <th className="px-1 text-left">UTC</th>
                    <th className="px-1 text-left">Kind</th>
                    <th className="px-1 text-left">Op</th>
                    <th className="px-1 text-left">Target</th>
                    <th className="px-1 text-left">Backend</th>
                    <th className="px-1 text-left">Signer</th>
                    <th className="px-1 text-left">Decision / ms</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.timeline.map((t) => (
                    <tr key={t.seq} className="border-t border-[color:var(--ghost-line)] text-[color:var(--ghost-ink)]">
                      <td className="px-1 py-0.5">{t.seq}</td>
                      <td className="px-1 py-0.5">{t.ts}</td>
                      <td className="px-1 py-0.5">{t.kind}</td>
                      <td className="px-1 py-0.5">{t.op || ""}</td>
                      <td className="px-1 py-0.5">{t.target || ""}</td>
                      <td className="px-1 py-0.5">{t.backend || ""}</td>
                      <td className="px-1 py-0.5">{t.signer || ""}</td>
                      <td className="px-1 py-0.5">{t.decision || (t.detectToContainMs != null ? `${t.detectToContainMs} ms` : "")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h2 className="font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">Alerts</h2>
            <div className="space-y-1">
              {detail.alerts.map((a) => (
                <div key={String(a.alertId)} className="ghost-glass rounded-[2px] p-2 font-mono text-[10px]">
                  <span className="text-[color:var(--ghost-ink)]">{a.rule}</span> · {a.severity} · {a.srcIp}:{a.dstPort} · {a.attack}
                  <div className="text-[color:var(--ghost-dim)]">{a.evidence}</div>
                </div>
              ))}
              {!detail.alerts.length && <div className="text-[11px] text-[color:var(--ghost-dim)]">No alerts in this run.</div>}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <h2 className="font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">
            Heimdall defensive feed{" "}
            <span className="text-[color:var(--ghost-dim)]">
              ({status?.feed?.total ?? 0} · chain {status?.feed?.verify?.ok ? "OK" : "—"})
            </span>
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="ghost-label">Severity</span>
              <select className="ghost-input font-mono" value={sev} onChange={(e) => setSev(e.target.value)}>
                {["info", "low", "medium", "high", "critical"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-grow flex-col gap-1">
              <span className="ghost-label">Defensive note</span>
              <input className="ghost-input font-mono" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="operator note (appended to the feed; no outbound)" maxLength={300} />
            </label>
            <button type="button" className="ghost-btn" onClick={() => void pushFeed()} disabled={!msg.trim()}>
              Append
            </button>
          </div>
          <div className="space-y-1" data-testid="cerberus-feed">
            {(status?.feed?.entries || []).map((e, i) => (
              <div key={i} className="ghost-glass rounded-[2px] p-2 font-mono text-[10px] text-[color:var(--ghost-dim)]">
                <span className="text-[color:var(--ghost-ink)]">{String(e.severity || e.kind)}</span> · {String(e.ts)} · {String(e.message || e.rule || "")}
              </div>
            ))}
            {!status?.feed?.entries?.length && (
              <div className="text-[11px] text-[color:var(--ghost-dim)]">
                <AlertTriangle size={11} className="mr-1 inline" /> Feed empty — ingest a verified run or append an operator note.
              </div>
            )}
          </div>
        </section>
      </div>
    </SuiteShell>
  )
}
