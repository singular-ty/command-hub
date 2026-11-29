"use client"

/**
 * Harmonic Resonance brain add-ins: one-click install of the whole brain, or switch single add-ins.
 * Talks to /api/harmonic/addins (hub token). Built-in code: install/enable is a local runtime switch.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useCallback, useEffect, useState } from "react"
import { Download, Power, Trash2 } from "lucide-react"

type Addin = {
  id: string
  name: string
  description: string
  version: string
  requires: string[]
  dependents: string[]
  files: string[]
  env?: string[]
  status: string
  experimental?: boolean
  state: { installed: boolean; enabled: boolean; installedAt?: string }
}

export function HarmonicAddins({ headers }: { headers: () => Record<string, string> }) {
  const [list, setList] = useState<Addin[] | null>(null)
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch("/api/harmonic/addins", { cache: "no-store", headers: headers() })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.ok) setList(j.addins)
    else setMsg(`load failed: ${j.error || r.status}${r.status === 401 || r.status === 403 ? " (set operator token)" : ""}`)
  }, [headers])
  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const act = async (action: string, id: string, cascade = false) => {
    setBusy(true)
    setMsg("")
    try {
      const r = await fetch("/api/harmonic/addins", { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: JSON.stringify({ action, id, cascade }) })
      const j = await r.json().catch(() => ({}))
      if (j.ok) {
        setList(j.summary.addins)
        setMsg(j.changed?.length ? `${action}: ${j.changed.join(", ")}` : `${action}: nothing to change`)
      } else if (j.error === "required_by_enabled_addins") {
        if (window.confirm(`${id} is required by ${j.blockedBy.join(", ")}. Switch those off too?`)) await act(action, id, true)
      } else setMsg(`${action} failed: ${j.error || r.status}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2" data-testid="harmonic-addins">
      <div className="flex items-center gap-2">
        <button disabled={busy} onClick={() => act("install", "harmonic-resonance-brain")} className="flex items-center gap-1 rounded border border-violet-500/60 px-2 py-1 text-[11px] text-violet-200 disabled:opacity-50">
          <Download className="h-3 w-3" /> Install Harmonic Resonance brain (all)
        </button>
        <span className="text-[10px] text-zinc-500">built-in code · local switch · no download</span>
      </div>
      {msg && <div className="text-[11px] text-zinc-400">{msg}</div>}
      {!list ? (
        <div className="text-xs text-zinc-500">loading add-ins…</div>
      ) : (
        <ul className="space-y-1">
          {list.map((a) => (
            <li key={a.id} className="rounded border border-zinc-800 p-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${a.state.enabled ? "bg-emerald-400" : a.state.installed ? "bg-amber-400" : "bg-zinc-600"}`} />
                <span className="text-zinc-200">{a.name}</span>
                <span className="text-zinc-500">{a.id} · v{a.version} · {a.status}</span>
                <span className="ml-auto flex gap-1">
                  {!a.state.installed ? (
                    <button disabled={busy} onClick={() => act("install", a.id)} className="rounded border border-zinc-700 px-1.5 text-zinc-300"><Download className="inline h-3 w-3" /> install</button>
                  ) : (
                    <>
                      <button disabled={busy} onClick={() => act(a.state.enabled ? "disable" : "enable", a.id)} className="rounded border border-zinc-700 px-1.5 text-zinc-300"><Power className="inline h-3 w-3" /> {a.state.enabled ? "disable" : "enable"}</button>
                      <button disabled={busy} onClick={() => act("uninstall", a.id)} className="rounded border border-zinc-700 px-1.5 text-zinc-400"><Trash2 className="inline h-3 w-3" /> uninstall</button>
                    </>
                  )}
                </span>
              </div>
              <div className="mt-1 text-zinc-400">{a.description}</div>
              <div className="mt-0.5 text-[10px] text-zinc-500">
                {a.requires.length ? `requires ${a.requires.join(", ")} · ` : ""}
                {a.env?.length ? `env ${a.env.join(", ")} · ` : ""}
                {a.files.length} files
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
