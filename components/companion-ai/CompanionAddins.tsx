"use client"

/**
 * Companion AI twin add-ins for the Marketplace: one-click install of the whole twin, or switch single add-ins.
 * Talks to /api/companion/ai (operator token). Install runs each add-in's real installer step (corpus pack build,
 * MITRE download, sandbox health check) and reports failures honestly.
 */
import { useCallback, useEffect, useState } from "react"
import { Download, Power, Trash2 } from "lucide-react"

type Addin = {
  id: string
  name: string
  description: string
  version: string
  requires: string[]
  status: string
  installer?: string
  state?: { installed: boolean; enabled: boolean; installedAt?: string; lastInstall?: { ok: boolean; detail: unknown } }
}

export function CompanionAddins({ headers }: { headers: () => Record<string, string> }) {
  const [list, setList] = useState<Addin[] | null>(null)
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch("/api/companion/ai", { cache: "no-store", headers: headers() })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.ok) setList(j.addins.addins)
    else setMsg(`load failed: ${j.error || r.status}`)
  }, [headers])
  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const act = async (op: string, id: string) => {
    setBusy(true)
    setMsg(op === "install" ? "installing… (knowledge builds and MITRE download can take a minute)" : "")
    try {
      const r = await fetch("/api/companion/ai", { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ action: "addin", id, op }) })
      const j = await r.json().catch(() => ({}))
      if (j.error === "required_by_enabled_addins") setMsg(`${id} is required by ${j.blockedBy.join(", ")} — switch those off first`)
      else if (!r.ok) setMsg(`${op} failed: ${j.error || r.status}${r.status === 401 || r.status === 403 ? " (set operator token)" : ""}`)
      else {
        const bad = (j.changed ?? []).filter((c: { installer?: { ok: boolean } }) => c.installer && !c.installer.ok).map((c: { id: string }) => c.id)
        setMsg(bad.length ? `${op}: installer step failed for ${bad.join(", ")} (see state)` : `${op}: ${(j.changed ?? []).map((c: { id: string }) => c.id).join(", ") || "nothing to change"}`)
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2" data-testid="companion-addins">
      <div className="flex items-center gap-2">
        <button disabled={busy} onClick={() => act("install", "companion-ai-twin")} className="ghost-btn text-[11px] disabled:opacity-50">
          <Download size={12} /> Install whole Companion AI twin
        </button>
        {msg && <span className="text-[11px] text-amber-300">{msg}</span>}
      </div>
      {!list && <div className="text-[11px] text-[color:var(--ghost-dim)]">loading…</div>}
      <div className="grid gap-2 md:grid-cols-2">
        {(list ?? []).map((a) => (
          <div key={a.id} className="rounded border border-white/10 bg-black/40 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[12px]">{a.name}</span>
              <span className={`text-[10px] ${a.status === "RUNNABLE" ? "text-emerald-400" : a.status === "PARTIAL" ? "text-amber-400" : "text-[color:var(--ghost-dim)]"}`}>{a.status}</span>
            </div>
            <p className="mt-1 text-[11px] text-[color:var(--ghost-dim)]">{a.description}</p>
            <div className="mt-1 flex items-center gap-2 text-[10px]">
              <span>{a.state?.enabled ? "enabled" : a.state?.installed ? "installed (off)" : "not installed"}</span>
              {a.state?.lastInstall && !a.state.lastInstall.ok && <span className="text-red-400">last install failed</span>}
              <span className="flex-1" />
              {!a.state?.installed ? (
                <button disabled={busy} className="ghost-btn" onClick={() => act("install", a.id)}><Download size={11} /> install</button>
              ) : (
                <>
                  <button disabled={busy} className="ghost-btn" onClick={() => act(a.state?.enabled ? "disable" : "enable", a.id)}><Power size={11} /> {a.state?.enabled ? "off" : "on"}</button>
                  {a.id !== "companion-ai-core" && <button disabled={busy} className="ghost-btn" onClick={() => act("uninstall", a.id)}><Trash2 size={11} /></button>}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
