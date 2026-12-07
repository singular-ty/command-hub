"use client"

/** Skill-pack selector for the hub / dev AI. Default off. Shows provenance verbatim. */
import { useCallback, useEffect, useState } from "react"

type Row = {
  id: string
  name: string
  mode: "off" | "auto" | "always"
  provenance: { origin: string; status: string; tokenSavings: string; measurementsFile: string | null }
}

export function SkillPackToggle({ className = "" }: { className?: string }) {
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/hub-skills", { cache: "no-store" })
      const d = await r.json()
      if (d.ok) setRows(d.skills || [])
      else setError(String(d.error || `HTTP ${r.status}`))
    } catch (e) {
      setError(String(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const set = async (id: string, mode: Row["mode"]) => {
    const r = await fetch("/api/hub-skills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, mode }),
    })
    const d = await r.json().catch(() => ({}))
    if (!d.ok) setError(String(d.error || "save failed"))
    await load()
  }

  return (
    <div className={`border border-white/20 p-3 space-y-2 font-mono text-xs ${className}`} data-testid="skill-pack-toggle">
      <p className="tracking-widest text-white/50">SKILL PACKS (system prompt)</p>
      {error ? <p className="text-white/70">{error}</p> : null}
      {rows.length === 0 && !error ? <p className="text-white/30">No packs installed under hub-skills/.</p> : null}
      {rows.map((s) => (
        <div key={s.id} className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-white">{s.name}</span>
            <select
              aria-label={`${s.name} mode`}
              value={s.mode}
              onChange={(e) => void set(s.id, e.target.value as Row["mode"])}
              className="bg-black border border-white/30 px-2 py-0.5 text-white rounded-none"
            >
              <option value="off">off</option>
              <option value="auto">auto (trigger match)</option>
              <option value="always">always</option>
            </select>
          </div>
          <p className="text-white/40">
            {s.provenance.origin} · {s.provenance.status} · token savings: {s.provenance.tokenSavings}
            {s.provenance.measurementsFile ? ` · measurements: ${s.provenance.measurementsFile}` : ""}
          </p>
        </div>
      ))}
    </div>
  )
}
