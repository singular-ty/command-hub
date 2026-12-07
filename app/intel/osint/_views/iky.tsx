"use client"

/**
 * /offsec/iky — iKy OSINT inside the Command Hub, in the Ghostlight HUD style.
 * Talks only to /api/offsec/iky (hub-token gated proxy to a locally running iKy backend).
 * If iKy is not running, the page says so and shows how to start it — never sample results.
 * iKy © Kennedy Bro (kennbroorg) and contributors, GPL-3.0 — https://github.com/kennbroorg/iKy
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { KeyRound, Play, RefreshCw, Scale, Server, ServerOff } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"
import { IkyResultView } from "@/components/offsec/iky-views"
import type { IkyModuleInfo } from "@/lib/offsec/iky/catalog"
import type { IkyView } from "@/lib/offsec/iky/normalize"

type IkyStatus =
  | { running: true; url: string; modules: string[]; keyFieldsSet: string[] | null }
  | { running: false; url: string | null; reason: string; startSteps: string[] }

interface StatusPayload {
  ok: boolean
  error?: string
  iky?: IkyStatus
  stage1Enabled?: boolean
  catalog?: IkyModuleInfo[]
  upstream?: { repo: string; commit: string; license: string }
}
interface Scope {
  id: string
  name: string
  active: boolean
  authorizedTargets: string[]
}

export default function IkyPage() {
  const [token, setToken] = useState("")
  const [status, setStatus] = useState<StatusPayload | null>(null)
  const [scopes, setScopes] = useState<Scope[]>([])
  const [scopeId, setScopeId] = useState("")
  const [attestation, setAttestation] = useState("")
  const [operator, setOperator] = useState("")
  const [module, setModule] = useState("github")
  const [selector, setSelector] = useState("")
  const [phase, setPhase] = useState<string>("")
  const [msg, setMsg] = useState("")
  const [view, setView] = useState<IkyView | null>(null)
  const [busy, setBusy] = useState(false)
  const cancel = useRef(false)

  const auth = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  const load = useCallback(async () => {
    setMsg("")
    try {
      const r = await fetch("/api/offsec/iky?op=status", { headers: auth(), cache: "no-store" })
      const d = (await r.json()) as StatusPayload
      setStatus(r.ok ? d : { ok: false, error: d.error || `HTTP ${r.status}` })
      if (r.ok) {
        const s = await fetch("/api/offsec/scope", { headers: auth() }).then((x) => x.json()).catch(() => ({}))
        if (Array.isArray(s?.scopes)) setScopes(s.scopes)
      }
    } catch (e) {
      setStatus({ ok: false, error: (e as Error).message })
    }
  }, [auth])

  useEffect(() => {
    void load()
    return () => {
      cancel.current = true
    }
  }, [load])

  const catalog = status?.catalog ?? []
  const info = catalog.find((m) => m.id === module)
  const keySet = status?.iky?.running ? status.iky.keyFieldsSet : null
  const missingKeys = useMemo(() => (info && keySet ? info.requires.filter((k) => !keySet.includes(k)) : []), [info, keySet])

  const run = useCallback(async () => {
    setMsg("")
    setView(null)
    setBusy(true)
    cancel.current = false
    try {
      setPhase("dispatching")
      const r = await fetch("/api/offsec/iky", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ module, selector, scopeId, attestation, operator }),
      })
      const d = await r.json()
      if (!r.ok || !d.ok) {
        setMsg(d.reason ? `Blocked at ladder stage ${d.stage}: ${d.reason}` : d.error || `HTTP ${r.status}`)
        setPhase("")
        return
      }
      const task: string = d.task
      for (let i = 0; i < 120 && !cancel.current; i++) {
        const s = await fetch(`/api/offsec/iky?op=state&task=${task}&module=${module}`, { headers: auth() }).then((x) => x.json())
        setPhase(`iKy task ${task.slice(0, 8)} · ${s.state || s.error}`)
        if (s.state === "SUCCESS" || s.state === "FAILURE" || !s.ok) break
        await new Promise((res) => setTimeout(res, 2000))
      }
      const res = await fetch(`/api/offsec/iky?op=result&task=${task}`, { headers: auth() })
      const rd = await res.json()
      if (!res.ok || !rd.ok) {
        setMsg(rd.error || `result HTTP ${res.status}`)
        return
      }
      setView(rd.view as IkyView)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [auth, module, selector, scopeId, attestation, operator])

  const iky = status?.iky

  return (
    <SuiteShell
      title="iKy OSINT"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/offsec/osint" label="OSINT Suite" />
          <SuiteNavLink href="/offsec/osint-enrich" label="OSINT Enrich" />
          <SuiteNavLink href="/offsec/graph" label="Entity Graph" />
          <SuiteNavLink href="/offsec/engagements" label="Engagements" />
          <SuiteNavLink href="/dev/marketplace" label="Marketplace" />
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-start gap-2 rounded border border-amber-700 bg-amber-950/30 p-2 text-xs text-amber-100" data-testid="iky-legal">
          <Scale size={16} className="mt-0.5 shrink-0" />
          <div>
            <b>Lawful, authorized OSINT only.</b> Looking up a person needs a lawful basis: yourself, their written consent, or an
            authorized engagement. Data-protection, anti-stalking and computer-misuse laws still apply to public data. Every run passes
            the staged legal ladder: Stage 1 <code>IKY_OSINT_ENABLED=1</code>, Stage 2 an active in-window engagement scope that lists
            the exact selector, Stage 3 the attestation <code>authorized under scope &lt;id&gt;</code>. Every attempt, allowed or
            blocked, goes to the hash-chained scope audit.
            {status?.ok && !status.stage1Enabled && <span className="ml-1 font-semibold text-red-300">Stage 1 is LOCKED on this hub.</span>}
          </div>
        </div>

        <div className="grid gap-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs md:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Hub API token</label>
            <input type="password" className="ghost-input" placeholder="Hub API token" value={token} onChange={(e) => setToken(e.target.value)} />
            <label className="ghost-label mt-1">Operator identity</label>
            <input className="ghost-input" value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="you@org" />
            <button type="button" className="ghost-btn mt-1 self-start" onClick={() => void load()}>
              <RefreshCw size={12} /> refresh
            </button>
          </div>
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Engagement scope</label>
            <select className="ghost-input" value={scopeId} onChange={(e) => setScopeId(e.target.value)} data-testid="iky-scope">
              <option value="">Select scope…</option>
              {scopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.active ? "(active)" : "(inactive)"} · {s.authorizedTargets.join(", ")}
                </option>
              ))}
            </select>
            <label className="ghost-label mt-1">Attestation</label>
            <input
              className="ghost-input"
              value={attestation}
              onChange={(e) => setAttestation(e.target.value)}
              placeholder={scopeId ? `authorized under scope ${scopeId}` : "authorized under scope <id>"}
            />
          </div>
          <div className="ghost-glass p-2" data-testid="iky-backend">
            {!status ? (
              <div className="text-[color:var(--ghost-faint)]">checking iKy backend…</div>
            ) : !status.ok ? (
              <div className="text-red-300">Hub said: {status.error}. Enter the hub token and press refresh.</div>
            ) : iky?.running ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-emerald-300">
                  <Server size={14} /> iKy backend running at <code>{iky.url}</code>
                </div>
                <div className="text-[color:var(--ghost-dim)]">{iky.modules.length} routes reported by iKy /tasklist</div>
                <div className="text-[color:var(--ghost-dim)]">
                  <KeyRound size={11} className="mr-1 inline" />
                  key fields filled in iKy: {iky.keyFieldsSet === null ? "unknown" : iky.keyFieldsSet.length ? iky.keyFieldsSet.join(", ") : "none"}
                </div>
              </div>
            ) : (
              <div className="space-y-1" data-testid="iky-not-running">
                <div className="flex items-center gap-2 text-red-300">
                  <ServerOff size={14} /> iKy not running
                </div>
                <div className="text-[color:var(--ghost-dim)]">{iky?.reason}</div>
                <div className="ghost-label mt-1">How to start it</div>
                <ol className="list-decimal space-y-0.5 pl-4 font-mono text-[10px] text-[color:var(--ghost-ink)]">
                  {iky?.startSteps.map((s) => <li key={s}>{s}</li>)}
                </ol>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs">
          <div className="flex flex-col gap-1">
            <label className="ghost-label">iKy module</label>
            <select className="ghost-input !w-56" value={module} onChange={(e) => setModule(e.target.value)} data-testid="iky-module">
              {catalog.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} · {m.selector}
                  {m.requires.length ? " · needs key" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Selector ({info?.selector ?? "username|email"})</label>
            <input className="ghost-input !w-72" value={selector} onChange={(e) => setSelector(e.target.value)} placeholder="username or email in your scope" data-testid="iky-selector" />
          </div>
          <button type="button" className="ghost-btn" data-on="true" disabled={busy || !iky?.running || !selector} onClick={() => void run()}>
            <Play size={12} /> run iKy
          </button>
          {info && (
            <div className="w-full text-[10px] text-[color:var(--ghost-faint)]">
              {info.requires.length ? `Needs iKy key fields: ${info.requires.join(", ")}${missingKeys.length && keySet ? ` (not filled: ${missingKeys.join(", ")})` : ""}. ` : "Keyless module. "}
              {info.cookies ? "Uses session cookies imported into iKy (never into the hub). " : ""}
              {info.tor ? "Full results need a tor SOCKS proxy. " : ""}
              Last box probe: {info.probe}.
            </div>
          )}
          {phase && <div className="w-full font-mono text-[11px] text-[color:var(--ghost-dim)]" data-testid="iky-phase">{phase}</div>}
          {msg && <div className="w-full font-mono text-[11px] text-amber-200" data-testid="iky-msg">{msg}</div>}
        </div>

        {view && <IkyResultView view={view} />}

        <div className="font-mono text-[10px] text-[color:var(--ghost-faint)]" data-testid="iky-credit">
          Data and module logic: iKy © Kennedy Bro (kennbroorg) and contributors, {status?.upstream?.license ?? "GPL-3.0"} —{" "}
          <a className="hover:underline" href={status?.upstream?.repo ?? "https://github.com/kennbroorg/iKy"} target="_blank" rel="noreferrer noopener">
            github.com/kennbroorg/iKy
          </a>
          {status?.upstream?.commit ? ` @ ${status.upstream.commit.slice(0, 7)}` : ""}. iKy runs as a separate local service; the hub
          proxies its HTTP API and redraws its graph, profile and timeline views in hub style. No iKy source is bundled. Hub integration:
          Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
        </div>
      </div>
    </SuiteShell>
  )
}
