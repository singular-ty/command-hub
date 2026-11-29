"use client"

/**
 * /offsec/iky console panels in the Ghostlight / BLACKFRAME HUD style:
 *  - IkyBackendPanel: running / not running / not configured / hub-token states, from the real
 *    /api/offsec/iky?op=status answer only (no optimistic "online").
 *  - IkyLadderStrip: shows which legal-ladder stages the CURRENT form satisfies. Display only;
 *    the server (lib/offsec/scope-ladder) is the authority and re-checks every dispatch.
 *  - IkyModuleBoard: every catalog module with what this iKy actually serves (/tasklist), which
 *    key fields are filled in iKy's own store (names only), and known upstream breakage.
 *
 * iKy (GPL-3.0) © Kennedy Bro (kennbroorg) and contributors — https://github.com/kennbroorg/iKy.
 * Independent hub UI; no iKy source or assets copied.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { KeyRound, Lock, Server, ServerOff, ShieldCheck, ShieldAlert, Unplug } from "lucide-react"
import type { IkyModuleInfo } from "@/lib/offsec/iky/catalog"
import type { IkyInstallInfo } from "@/lib/offsec/iky/install"

export type IkyStatusView =
  | { running: true; url: string; modules: string[]; keyFieldsSet: string[] | null }
  | { running: false; url: string | null; reason: string; startSteps: string[] }

export interface IkyStatusPayload {
  ok: boolean
  error?: string
  iky?: IkyStatusView
  stage1Enabled?: boolean
  install?: IkyInstallInfo
  catalog?: IkyModuleInfo[]
  upstream?: { repo: string; commit: string; license: string }
}

export type IkyBackendState = "checking" | "hub-auth" | "not-configured" | "not-running" | "running"

export function ikyBackendState(status: IkyStatusPayload | null): IkyBackendState {
  if (!status) return "checking"
  if (!status.ok || !status.iky) return "hub-auth"
  if (status.iky.running) return "running"
  return status.iky.url === null ? "not-configured" : "not-running"
}

const MODE_LABEL: Record<IkyInstallInfo["mode"], string> = {
  "compose-overlay": "docker-compose.iky.yml (installed with the hub)",
  "docker-host": "iKy on the Docker host",
  "native-loopback": "native iKy on loopback",
  lan: "iKy on a private-LAN host",
  "unset-default": "IKY_API_URL unset → default 127.0.0.1:5000",
}

export function IkyBackendPanel({ status }: { status: IkyStatusPayload | null }) {
  const state = ikyBackendState(status)
  const iky = status?.iky
  const inst = status?.install
  return (
    <div className="ghost-glass space-y-1 p-2" data-testid="iky-backend" data-state={state}>
      {state === "checking" && <div className="text-[color:var(--ghost-faint)]">checking iKy backend…</div>}
      {state === "hub-auth" && (
        <div className="flex items-start gap-2 text-[color:var(--ghost-danger)]">
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>
            Hub said: {status?.error || "no status"}. Enter the hub token and press refresh. (iKy state is only shown to an authenticated
            operator.)
          </span>
        </div>
      )}
      {state === "running" && iky?.running && (
        <>
          <div className="flex items-center gap-2 text-emerald-300">
            <Server size={14} /> iKy backend running at <code>{iky.url}</code>
          </div>
          <div className="text-[color:var(--ghost-dim)]">{iky.modules.length} routes reported by iKy /tasklist</div>
          <div className="text-[color:var(--ghost-dim)]">
            <KeyRound size={11} className="mr-1 inline" />
            key fields filled in iKy: {iky.keyFieldsSet === null ? "unknown" : iky.keyFieldsSet.length ? iky.keyFieldsSet.join(", ") : "none"}
          </div>
        </>
      )}
      {(state === "not-running" || state === "not-configured") && iky && !iky.running && (
        <div className="space-y-1" data-testid="iky-not-running">
          <div className="flex items-center gap-2 text-red-300">
            {state === "not-configured" ? <Unplug size={14} /> : <ServerOff size={14} />}
            {state === "not-configured" ? "iKy not configured" : "iKy not running"}
          </div>
          <div className="text-[color:var(--ghost-dim)]">{iky.reason}</div>
          {inst && (
            <div className="font-mono text-[10px] text-[color:var(--ghost-ink)]" data-testid="iky-start-command">
              <span className="ghost-label">start</span> {inst.startCommand}
              <br />
              <span className="ghost-label">check</span> {inst.checkCommand}
            </div>
          )}
          <div className="ghost-label mt-1">How to start it</div>
          <ol className="list-decimal space-y-0.5 pl-4 font-mono text-[10px] text-[color:var(--ghost-ink)]">
            {iky.startSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {inst && state !== "checking" && state !== "hub-auth" && (
        <div className="flex flex-wrap gap-1 pt-1">
          <span className="ghost-chip" title="derived from IKY_API_URL">
            {MODE_LABEL[inst.mode]}
          </span>
          <span className="ghost-chip" title={inst.pinnedCommit}>
            pinned {inst.pinnedCommit.slice(0, 7)}
          </span>
        </div>
      )}
    </div>
  )
}

export interface LadderInput {
  stage1Enabled: boolean | undefined
  scope: { id: string; active: boolean; authorizedTargets: string[] } | undefined
  selector: string
  attestation: string
}

export function ladderView(i: LadderInput): { stage: 1 | 2 | 3; ok: boolean; why: string }[] {
  const sel = i.selector.trim()
  const s2 = !!i.scope && i.scope.active && !!sel && i.scope.authorizedTargets.some((t) => t.toLowerCase() === sel.toLowerCase())
  const expected = i.scope ? `authorized under scope ${i.scope.id}` : ""
  const att = i.attestation.trim().toLowerCase()
  return [
    { stage: 1, ok: i.stage1Enabled === true, why: i.stage1Enabled ? "IKY_OSINT_ENABLED=1 on this hub" : "IKY_OSINT_ENABLED is not 1 on this hub" },
    {
      stage: 2,
      ok: s2,
      why: !i.scope ? "no scope selected" : !i.scope.active ? "scope inactive" : !sel ? "no selector" : s2 ? "selector listed in scope" : "selector not an exact scope target (server decides)",
    },
    {
      stage: 3,
      // Mirrors lib/offsec/scope-ladder.ts stage 3 (case-insensitive phrase or scope id).
      ok: !!expected && (att.includes(i.scope!.id.toLowerCase()) || att.includes("authorized under scope")),
      why: expected ? (att ? "attestation given" : `type: ${expected}`) : "select a scope first",
    },
  ]
}

export function IkyLadderStrip(props: LadderInput) {
  const rows = ladderView(props)
  return (
    <div className="flex flex-wrap items-center gap-2 text-[10px]" data-testid="iky-ladder">
      <span className="ghost-label">legal ladder (server re-checks)</span>
      {rows.map((r) => (
        <span key={r.stage} className={`ghost-chip ${r.ok ? "accent" : "warn"}`} data-stage={r.stage} data-ok={r.ok ? "1" : "0"} title={r.why}>
          {r.ok ? <ShieldCheck size={10} /> : <ShieldAlert size={10} />} stage {r.stage} · {r.why}
        </span>
      ))}
    </div>
  )
}

type ModuleState = "served" | "not-served" | "upstream-broken" | "unknown"

export function moduleState(m: IkyModuleInfo, iky: IkyStatusView | undefined): ModuleState {
  if (/^upstream|discontinued/i.test(m.probe)) return "upstream-broken"
  if (!iky?.running) return "unknown"
  return iky.modules.includes(m.id) ? "served" : "not-served"
}

const CAT_ORDER: IkyModuleInfo["category"][] = ["identity", "social", "leaks", "reputation", "search", "music", "dating-payments"]

export function IkyModuleBoard({
  catalog,
  iky,
  selected,
  onSelect,
}: {
  catalog: IkyModuleInfo[]
  iky: IkyStatusView | undefined
  selected: string
  onSelect: (id: string) => void
}) {
  const keySet = iky?.running ? iky.keyFieldsSet : null
  const cats = CAT_ORDER.filter((c) => catalog.some((m) => m.category === c))
  return (
    <div className="space-y-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs" data-testid="iky-module-board">
      <div className="flex flex-wrap items-center gap-2">
        <span className="ghost-label">module board</span>
        <span className="text-[10px] text-[color:var(--ghost-faint)]">
          live = served by this iKy&apos;s /tasklist · keys = names filled in iKy&apos;s own apikeys.json · broken = measured upstream at the pinned commit
        </span>
      </div>
      {cats.map((c) => (
        <div key={c} className="flex flex-wrap items-center gap-1">
          <span className="w-28 shrink-0 font-mono text-[10px] uppercase tracking-wider text-[color:var(--ghost-faint)]">{c}</span>
          {catalog
            .filter((m) => m.category === c)
            .map((m) => {
              const st = moduleState(m, iky)
              const missing = keySet ? m.requires.filter((k) => !keySet.includes(k)) : m.requires
              const keyTag = m.requires.length ? (keySet && missing.length === 0 ? "keys ok" : "key needed") : ""
              const tone = st === "served" && !(m.requires.length && missing.length) ? "accent" : st === "upstream-broken" || st === "not-served" ? "warn" : ""
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`ghost-chip ${tone} ${selected === m.id ? "!border-[color:var(--ghost-ink)] !text-[color:var(--ghost-ink)]" : ""}`}
                  data-module={m.id}
                  data-state={st}
                  onClick={() => onSelect(m.id)}
                  title={`${m.label} · ${m.selector} · ${st}${m.requires.length ? ` · needs ${m.requires.join(", ")}` : ""} · box probe: ${m.probe}`}
                >
                  {m.label}
                  {st === "upstream-broken" && " · broken"}
                  {st === "not-served" && " · absent"}
                  {keyTag && ` · ${keyTag}`}
                  {m.tor && " · tor"}
                </button>
              )
            })}
        </div>
      ))}
    </div>
  )
}
