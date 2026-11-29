"use client"

/**
 * Companion AI — operator side panel: approvals, per-capability permissions (default OFF), measured growth, add-ins,
 * curriculum, settings. Operator actions use the hub token (stored under "hub-api-token").
 */
import { Check, GraduationCap, KeyRound, Package, Shield, Sparkles, X } from "lucide-react"
import { ModelsBridges } from "./ModelsBridges"
import type { Status } from "./types"

export type OpsPanel = "approvals" | "permissions" | "models" | "bridges" | "growth" | "addins" | "curriculum" | "settings"
const AUTH_STORAGE_ID = "hub-api-token"
const tab = (a: boolean) => `rounded px-2 py-1 text-[11px] uppercase tracking-wider ${a ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`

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
        <div className="flex flex-wrap gap-1 rounded border border-zinc-800 bg-black/40 p-1">
          {(["approvals", "permissions", "models", "bridges", "growth", "addins", "curriculum", "settings"] as const).map((p) => (
            <button key={p} type="button" className={tab(panel === p)} onClick={() => setPanel(p)}>
              {p}
              {p === "approvals" && s?.pending.length ? ` (${s.pending.length})` : ""}
            </button>
          ))}
        </div>
        {note ? <div className="rounded border border-amber-900 bg-amber-950/30 p-2 text-xs text-amber-200">{note}</div> : null}

        {panel === "models" || panel === "bridges" ? <ModelsBridges view={panel} token={token} /> : null}

        {panel === "approvals" && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center gap-1 text-zinc-300"><Shield size={13} /> Pending actions (you approve each one)</div>
            {!s?.pending.length ? <div className="text-zinc-500">Nothing waiting.</div> : null}
            {s?.pending.map((a) => (
              <div key={a.id} className="rounded border border-amber-900/60 bg-black/50 p-2">
                <div className="font-mono text-amber-200">{a.tool}</div>
                <div className="text-zinc-400">{a.why}</div>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-[10px] text-zinc-500">{JSON.stringify(a.args, null, 1)}</pre>
                <div className="mt-1 flex gap-2">
                  <button type="button" className="ghost-btn !py-1 text-emerald-300" onClick={() => void decideAction(a.id, true)}><Check size={12} /> Approve</button>
                  <button type="button" className="ghost-btn !py-1 text-rose-300" onClick={() => void decideAction(a.id, false)}><X size={12} /> Deny</button>
                </div>
              </div>
            ))}
            <div className="pt-1 text-zinc-500">Recent</div>
            {s?.recentActions.slice(0, 8).map((a) => (
              <div key={a.id} className="font-mono text-[10px] text-zinc-500">{a.tool} · {a.status}{a.reason ? ` · ${a.reason}` : ""}</div>
            ))}
          </div>
        )}

        {panel === "permissions" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-1"><KeyRound size={13} /> Capabilities (default OFF)</span>
              <button type="button" className="ghost-btn !py-0.5 text-rose-300" onClick={() => void op({ action: "revoke_all" })}>Revoke all</button>
            </div>
            {Object.entries(s.capabilities).map(([cap, c]) => (
              <div key={cap} className="rounded border border-zinc-800 p-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-zinc-200">{cap}</span>
                  <span className="flex gap-1">
                    {(["off", "ask", "auto"] as const).map((m) => (
                      <button key={m} type="button" disabled={m === "auto" && c.destructive} className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${s.grants[cap]?.mode === m ? (m === "off" ? "bg-zinc-700 text-zinc-100" : m === "ask" ? "bg-amber-800 text-amber-100" : "bg-emerald-800 text-emerald-100") : "bg-zinc-900 text-zinc-500"} disabled:opacity-30`} onClick={() => void op({ action: "grant", cap, mode: m })}>
                        {m}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="mt-1 text-zinc-500">{c.label}{s.grants[cap]?.expiresAt ? ` · auto until ${new Date(s.grants[cap].expiresAt!).toLocaleTimeString()}` : ""}</div>
              </div>
            ))}
            <div className="text-zinc-500">ask = it proposes, you approve each action · auto = runs without asking until it expires (non-destructive only) · every step is in the signed audit log.</div>
          </div>
        )}

        {panel === "growth" && s && (
          <div className="space-y-1 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <div className="flex items-center gap-1"><Sparkles size={13} className="text-violet-300" /> Growth (measured)</div>
            {Object.entries(s.growth).filter(([k]) => k !== "label").map(([k, v]) => (
              <div key={k} className="flex justify-between font-mono"><span className="text-zinc-500">{k}</span><span>{String(v)}</span></div>
            ))}
            <div className="pt-1 text-zinc-500">{String(s.growth.label)}</div>
            <div className="pt-2 text-zinc-400">SYMTRAIN pack: {s.symtrain.verifiedPack ? `${s.symtrain.verifiedPack} · test acc ${s.symtrain.testAccuracy} · gate ${s.symtrain.gate}` : "no verified pack registered (gate: none)"}</div>
            <div className="text-zinc-400">Knowledge: {Object.entries(s.knowledge.packs).map(([k, v]) => `${k} ${v}`).join(" · ") || "not built"} ({s.knowledge.retrieval})</div>
            <div className="text-zinc-400">Scrub: {s.knowledge.scrubReport ? `${s.knowledge.scrubReport.ok ? "PASS" : "FAIL"} · ${s.knowledge.scrubReport.totals?.redactions ?? 0} redactions` : "not built"}</div>
            <div className="text-zinc-400">Sandbox: {s.sandbox.ok ? `up (${(s.sandbox.shells ?? []).join(", ")})` : s.sandbox.detail}</div>
          </div>
        )}

        {panel === "addins" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-1"><Package size={13} /> Add-ins</span>
              <button type="button" className="ghost-btn !py-0.5" onClick={() => void op({ action: "addin", id: s.addins.bundle, op: "install" })}>Install all</button>
            </div>
            {s.addins.addins.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded border border-zinc-800 p-2">
                <div>
                  <div className="text-zinc-200">{a.name}</div>
                  <div className="font-mono text-[10px] text-zinc-500">{a.id} · {a.status}{a.state.lastInstall ? ` · last install ${a.state.lastInstall.ok ? "ok" : "failed"}` : ""}</div>
                </div>
                <button type="button" className="ghost-btn !py-0.5" onClick={() => void op({ action: "addin", id: a.id, op: "install" })}>{a.installer ? "Install / refresh" : a.state.enabled ? "Enabled" : "Enable"}</button>
              </div>
            ))}
          </div>
        )}

        {panel === "curriculum" && s && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1"><GraduationCap size={13} /> Socratic curriculum ({s.curriculum.lessons} lessons)</span>
              <button type="button" className="ghost-btn !py-0.5" disabled={busy} onClick={async () => { setBusy(true); await op({ action: "curriculum_run" }); setBusy(false) }}>Run</button>
            </div>
            {s.curriculum.latest ? (
              <>
                <div>Last run {new Date(s.curriculum.latest.finished).toLocaleString()}: first try {s.curriculum.latest.firstTryPass}/{s.curriculum.latest.graded} · after retry {s.curriculum.latest.afterRetryPass}/{s.curriculum.latest.graded} graded</div>
                {s.curriculum.latest.results.map((r) => (
                  <div key={r.id} className="font-mono text-[10px]"><span className={r.first.pass ? "text-emerald-300" : r.retry?.pass ? "text-amber-300" : "text-rose-300"}>{r.first.pass ? "PASS" : r.retry?.pass ? "PASS(retry)" : "FAIL"}</span> {r.id} — {r.retry?.detail ?? r.first.detail}</div>
                ))}
              </>
            ) : (
              <div className="text-zinc-500">No run yet.</div>
            )}
            {s.curriculum.questions.length ? <div className="pt-1 text-zinc-400">Questions it filed for you:</div> : null}
            {s.curriculum.questions.map((q, i) => (
              <div key={i} className="text-zinc-400">• {q.question}</div>
            ))}
          </div>
        )}

        {panel === "settings" && (
          <div className="space-y-2 rounded border border-zinc-800 bg-black/40 p-3 text-xs text-zinc-300">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">Hub token (for approvals, permissions, add-ins)</span>
              <input type="password" className="ghost-input rounded border border-zinc-700 bg-black/60 px-2 py-1 font-mono" value={token} placeholder="HUB_API_TOKEN" onChange={(e) => { setToken(e.target.value); try { localStorage.setItem(AUTH_STORAGE_ID, e.target.value) } catch { /* ignore */ } }} />
            </label>
            {s ? (
              <div className="space-y-0.5 font-mono text-[10px] text-zinc-500">
                {Object.entries(s.config.keys).map(([k, v]) => (
                  <div key={k}>{k}: {v ? "set" : "not set"}</div>
                ))}
              </div>
            ) : null}
            <button type="button" className="ghost-btn !py-0.5 text-rose-300" onClick={() => { if (window.confirm("Wipe the companion's encrypted memory?")) void op({ action: "forget" }) }}>Forget memory</button>
          </div>
        )}
      </aside>
  )
}
