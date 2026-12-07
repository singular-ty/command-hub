"use client"

import { useCallback, useEffect, useState } from "react"
import { Anchor, Copy, Check, RefreshCw, Monitor, Globe } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"
import type { HookPoint } from "@/lib/offsec/hooks"

const STATUS_LABEL: Record<HookPoint["status"], string> = {
  available: "available · detected",
  not_installed: "not installed",
  wip: "WIP · not functional",
  reference: "reference only · not bundled",
}

function CopyCmd({ cmd }: { cmd: string }) {
  const [c, setC] = useState(false)
  return (
    <div className="mt-2 flex items-start gap-2 rounded-[2px] border border-[color:var(--ghost-line)] bg-black/40 p-2">
      <pre className="ghost-scroll flex-1 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[10px] text-[color:var(--ghost-ink)]">{cmd}</pre>
      <button
        type="button"
        className="ghost-icon-btn"
        title="Copy (runs nothing)"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd)
            setC(true)
            setTimeout(() => setC(false), 1200)
          } catch {
            /* ignore */
          }
        }}
      >
        {c ? <Check size={11} /> : <Copy size={11} />}
      </button>
    </div>
  )
}

function HookCard({ h }: { h: HookPoint }) {
  const chip = h.status === "available" ? "accent" : h.status === "wip" || h.status === "reference" ? "warn" : ""
  return (
    <div className="ghost-glass ghost-brackets rounded-[2px] p-3" data-testid={`hook-${h.id}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12px] uppercase tracking-[0.08em] text-[color:var(--ghost-ink)]">{h.title}</span>
        <span className={`ghost-chip ${chip}`}>{STATUS_LABEL[h.status]}</span>
      </div>
      <p className="mt-1 text-[11px] text-[color:var(--ghost-dim)]">{h.use}</p>
      <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-[color:var(--ghost-faint)]">
        {h.evidence.map((e) => (
          <li key={e}>› {e}</li>
        ))}
      </ul>
      {h.command && h.status !== "wip" && <CopyCmd cmd={h.command} />}
      <p className="mt-2 text-[10px] text-[color:var(--ghost-dim)]">{h.legal}</p>
    </div>
  )
}

export default function HooksPage() {
  const [token, setToken] = useState("")
  const [hooks, setHooks] = useState<HookPoint[] | null>(null)
  const [state, setState] = useState<"loading" | "ok" | "auth" | "error">("loading")
  const [err, setErr] = useState("")

  const load = useCallback(async () => {
    setState("loading")
    try {
      const r = await fetch("/api/offsec/hooks", { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      if (r.status === 401 || r.status === 403) {
        setHooks(null)
        setState("auth")
        return
      }
      const d = await r.json()
      if (d?.ok) {
        setHooks(d.hooks)
        setState("ok")
      } else {
        setErr(String(d?.error || r.status))
        setState("error")
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "network error")
      setState("error")
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const os = (hooks || []).filter((h) => h.layer === "os")
  const browser = (hooks || []).filter((h) => h.layer === "browser")

  return (
    <SuiteShell
      title="OFFSEC // OS + BROWSER HOOKS"
      status="local"
      nav={
        <>
          <SuiteNavLink href="/offsec" label="Arsenal" />
          <SuiteNavLink href="/offsec/lab" label="WIP Lab" />
          <SuiteNavLink href="/offsec/bounty" label="Bug Bounty" />
        </>
      }
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="ghost-glass ghost-brackets rounded-[2px] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-sm uppercase tracking-[0.14em] text-[color:var(--ghost-ink)]">
              <Anchor size={15} /> Hook points
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                placeholder="Operator token (if required)"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="rounded-[2px] border border-[color:var(--ghost-line)] bg-black/40 px-2 py-1 font-mono text-[11px] text-[color:var(--ghost-ink)]"
              />
              <button type="button" className="ghost-icon-btn" onClick={() => void load()} title="Re-detect">
                <RefreshCw size={13} className={state === "loading" ? "animate-spin" : ""} />
              </button>
            </div>
          </div>
          <p className="mt-1 text-[12px] text-[color:var(--ghost-dim)]">
            Real, read-only detection of instrumentation installed on this host. The hub installs <b>no</b> OS or browser hooks.
            Hub-side hook points are WIP, and commands are copy-only for your own authorized terminal.
          </p>
        </div>

        {state === "auth" && (
          <div className="ghost-glass rounded-[2px] p-3 text-[11px] text-[color:var(--ghost-dim)]">
            Hub auth required. Enter the operator token (HUB_API_TOKEN). Nothing is shown or assumed without it.
          </div>
        )}
        {state === "error" && (
          <div className="ghost-glass rounded-[2px] p-3 text-[11px] text-[color:var(--ghost-dim)]">Detection failed: {err}. Nothing assumed.</div>
        )}

        {state === "ok" && (
          <>
            <section>
              <h2 className="mb-2 flex items-center gap-2 font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">
                <Monitor size={14} /> OS layer
              </h2>
              <div className="grid gap-2 lg:grid-cols-2">{os.map((h) => <HookCard key={h.id} h={h} />)}</div>
            </section>
            <section>
              <h2 className="mb-2 flex items-center gap-2 font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--ghost-ink)]">
                <Globe size={14} /> Browser layer
              </h2>
              <div className="grid gap-2 lg:grid-cols-2">{browser.map((h) => <HookCard key={h.id} h={h} />)}</div>
            </section>
          </>
        )}
      </div>
    </SuiteShell>
  )
}
