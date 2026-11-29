"use client"

/**
 * Companion AI — operator side panel: approvals, per-capability permissions (default OFF), measured growth, add-ins,
 * curriculum, settings. Operator actions use the hub token (stored under "hub-api-token").
 */
import { CheckIcon, CloseIcon, CurriculumIcon, KeyIcon, PackageIcon, ShieldIcon, SparklesIcon } from "@/components/ui/icons"
import { ModelsBridges } from "./ModelsBridges"
import type { Status } from "./types"

export type OpsPanel = "approvals" | "permissions" | "models" | "bridges" | "growth" | "addins" | "curriculum" | "settings"
const AUTH_STORAGE_ID = "hub-api-token"
/** Hub chrome: ghost-glass + L-bracket panel, ghost-titlebar heading, ghost-btn / ghost-chip controls. */
const panelCls = "ghost-glass ghost-brackets space-y-2 rounded-sm p-3 text-xs text-[color:var(--ghost-dim)]"
const rowCls = "rounded-sm border border-[color:var(--ghost-line)] bg-black/30 p-2"
const headCls = "flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[color:var(--ghost-ink)]"

export function CompanionOps(props: {
  s: Status | null
  panel: OpsPanel
  setPanel: (p: OpsPanel) => void
  note: string
  token: string
  setToken: (t: string) => void
  op: (body: Record<string, unknown>) => Promise<{ ok?: boolean; [k: string]: unknown } | null>
  decideAction: (id: string, approve: boolean) => Promise<void>
  busy: boolean
  setBusy: (b: boolean) => void
}) {
  const { s, panel, setPanel, note, token, setToken, op, decideAction, busy, setBusy } = props
  return (
      <aside className="space-y-3">
        <div className="ghost-glass ghost-brackets flex flex-wrap gap-1 rounded-sm p-1.5" role="tablist" aria-label="Ops panels">
          {(["approvals", "permissions", "models", "bridges", "growth", "addins", "curriculum", "settings"] as const).map((p) => (
            <button key={p} type="button" role="tab" aria-selected={panel === p} className="ghost-btn" data-on={panel === p} onClick={() => setPanel(p)}>
              {p}
              {p === "approvals" && s?.pending.length ? ` (${s.pending.length})` : ""}
            </button>
          ))}
        </div>
        {note ? <div className="ghost-chip warn !flex !whitespace-normal !normal-case !tracking-normal p-2 text-[11px]" role="status">{note}</div> : null}

        {panel === "models" || panel === "bridges" ? <ModelsBridges view={panel} token={token} /> : null}

        {panel === "approvals" && (
          <div className={panelCls} data-testid="approvals-panel">
            <div className={headCls}><ShieldIcon size={14} /> Pending actions (you approve each one)</div>
            {!s?.pending.length ? <div className="text-[color:var(--ghost-faint)]">Nothing waiting.</div> : null}
            {s?.pending.map((a) => (
              <div key={a.id} className={`${rowCls} !border-amber-500/40`}>
                <div className="font-mono text-[#d9c58f]">{a.tool}</div>
                <div>{a.why}</div>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[10px] text-[color:var(--ghost-faint)]">{JSON.stringify(a.args, null, 1)}</pre>
                <div className="mt-1 flex gap-2">
                  <button type="button" className="ghost-btn text-emerald-300" onClick={() => void decideAction(a.id, true)}><CheckIcon size={14} /> Approve</button>
                  <button type="button" className="ghost-btn danger" onClick={() => void decideAction(a.id, false)}><CloseIcon size={14} /> Deny</button>
                </div>
              </div>
            ))}
            <div className="ghost-label pt-1">Recent</div>
            {s?.recentActions.slice(0, 8).map((a) => (
              <div key={a.id} className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{a.tool} · {a.status}{a.reason ? ` · ${a.reason}` : ""}</div>
            ))}
          </div>
        )}

        {panel === "permissions" && s && (
          <div className={panelCls} data-testid="permissions-panel">
            <div className="flex items-center justify-between">
              <span className={headCls}><KeyIcon size={14} /> Capabilities (default OFF)</span>
              <button type="button" className="ghost-btn danger" onClick={() => void op({ action: "revoke_all" })}>Revoke all</button>
            </div>
            {Object.entries(s.capabilities).map(([cap, c]) => (
              <div key={cap} className={rowCls}>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[color:var(--ghost-ink)]">{cap}</span>
                  <span className="flex gap-1">
                    {(["off", "ask", "auto"] as const).map((m) => (
                      <button key={m} type="button" disabled={m === "auto" && c.destructive} data-on={s.grants[cap]?.mode === m} className={`ghost-btn !px-1.5 !py-0.5 ${s.grants[cap]?.mode === m ? (m === "ask" ? "!border-amber-500/50 !text-[#d9c58f]" : m === "auto" ? "!border-emerald-500/50 !text-emerald-300" : "") : ""}`} onClick={() => void op({ action: "grant", cap, mode: m })}>
                        {m}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="mt-1">{c.label}{s.grants[cap]?.expiresAt ? ` · auto until ${new Date(s.grants[cap].expiresAt!).toLocaleTimeString()}` : ""}</div>
              </div>
            ))}
            <div className="text-[color:var(--ghost-faint)]">ask = it proposes, you approve each action · auto = runs without asking until it expires (non-destructive only) · every step is in the signed audit log.</div>
          </div>
        )}

        {panel === "growth" && s && (
          <div className={panelCls} data-testid="growth-panel">
            <div className={headCls}><SparklesIcon size={14} className="text-violet-300" /> Growth (measured)</div>
            {Object.entries(s.growth).filter(([k]) => k !== "label").map(([k, v]) => (
              <div key={k} className="flex justify-between font-mono"><span className="text-[color:var(--ghost-faint)]">{k}</span><span className="text-[color:var(--ghost-ink)]">{String(v)}</span></div>
            ))}
            <div className="pt-1 text-[color:var(--ghost-faint)]">{String(s.growth.label)}</div>
            <div className="pt-2">SYMTRAIN pack: {s.symtrain.verifiedPack ? `${s.symtrain.verifiedPack} · test acc ${s.symtrain.testAccuracy} · gate ${s.symtrain.gate}` : "no verified pack registered (gate: none)"}</div>
            <div>Knowledge: {Object.entries(s.knowledge.packs).map(([k, v]) => `${k} ${v}`).join(" · ") || "not built"} ({s.knowledge.retrieval})</div>
            <div>Scrub: {s.knowledge.scrubReport ? `${s.knowledge.scrubReport.ok ? "PASS" : "FAIL"} · ${s.knowledge.scrubReport.totals?.redactions ?? 0} redactions` : "not built"}</div>
            <div>Sandbox: {s.sandbox.ok ? `up (${(s.sandbox.shells ?? []).join(", ")})` : s.sandbox.detail}</div>
          </div>
        )}

        {panel === "addins" && s && (
          <div className={panelCls} data-testid="addins-panel">
            <div className="flex items-center justify-between">
              <span className={headCls}><PackageIcon size={14} /> Add-ins</span>
              <button type="button" className="ghost-btn" onClick={() => void op({ action: "addin", id: s.addins.bundle, op: "install" })}>Install all</button>
            </div>
            {s.addins.addins.map((a) => (
              <div key={a.id} className={`${rowCls} flex items-center justify-between gap-2`}>
                <div>
                  <div className="text-[color:var(--ghost-ink)]">{a.name}</div>
                  <div className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{a.id} · {a.status}{a.state.lastInstall ? ` · last install ${a.state.lastInstall.ok ? "ok" : "failed"}` : ""}</div>
                </div>
                <button type="button" className="ghost-btn" onClick={() => void op({ action: "addin", id: a.id, op: "install" })}>{a.installer ? "Install / refresh" : a.state.enabled ? "Enabled" : "Enable"}</button>
              </div>
            ))}
          </div>
        )}

        {panel === "curriculum" && s && (
          <div className={panelCls} data-testid="curriculum-panel">
            <div className="flex items-center justify-between">
              <span className={headCls}><CurriculumIcon size={14} /> Socratic curriculum ({s.curriculum.lessons} lessons)</span>
              <button type="button" className="ghost-btn" disabled={busy} onClick={async () => { setBusy(true); await op({ action: "curriculum_run" }); setBusy(false) }}>Run</button>
            </div>
            {s.curriculum.latest ? (
              <>
                <div>Last run {new Date(s.curriculum.latest.finished).toLocaleString()}: first try {s.curriculum.latest.firstTryPass}/{s.curriculum.latest.graded} · after retry {s.curriculum.latest.afterRetryPass}/{s.curriculum.latest.graded} graded</div>
                {s.curriculum.latest.results.map((r) => (
                  <div key={r.id} className="font-mono text-[10px]"><span className={r.first.pass ? "text-emerald-300" : r.retry?.pass ? "text-amber-300" : "text-rose-300"}>{r.first.pass ? "PASS" : r.retry?.pass ? "PASS(retry)" : "FAIL"}</span> {r.id} — {r.retry?.detail ?? r.first.detail}</div>
                ))}
              </>
            ) : (
              <div className="text-[color:var(--ghost-faint)]">No run yet.</div>
            )}
            {s.curriculum.questions.length ? <div className="ghost-label pt-1">Questions it filed for you</div> : null}
            {s.curriculum.questions.map((q, i) => (
              <div key={i}>• {q.question}</div>
            ))}
          </div>
        )}

        {panel === "settings" && (
          <div className={panelCls} data-testid="settings-panel">
            <label className="flex flex-col gap-1">
              <span className="ghost-label">Hub token (for approvals, permissions, add-ins)</span>
              <input type="password" className="ghost-input font-mono" value={token} placeholder="HUB_API_TOKEN" onChange={(e) => { setToken(e.target.value); try { localStorage.setItem(AUTH_STORAGE_ID, e.target.value) } catch { /* ignore */ } }} />
            </label>
            {s ? (
              <div className="space-y-0.5 font-mono text-[10px] text-[color:var(--ghost-faint)]">
                {Object.entries(s.config.keys).map(([k, v]) => (
                  <div key={k}>{k}: {v ? "set" : "not set"}</div>
                ))}
              </div>
            ) : null}
            <button type="button" className="ghost-btn danger" onClick={() => { if (window.confirm("Wipe the companion's encrypted memory?")) void op({ action: "forget" }) }}>Forget memory</button>
          </div>
        )}
      </aside>
  )
}
