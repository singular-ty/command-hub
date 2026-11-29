"use client"

/**
 * Hub API token entry (GB-76, 2026-11-29). When HUB_API_TOKEN is set server-side, every
 * /api/* call needs `Authorization: Bearer <token>`; lib/client/hub-auth-fetch.ts attaches it
 * from localStorage key "hub-api-token". This field writes/clears that key and tests it
 * against a real API route. The token is never sent anywhere except same-origin /api/*.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useEffect, useState } from "react"
import { HUB_TOKEN_STORAGE_KEY } from "@/lib/client/hub-auth-fetch"

type Probe = { state: "idle" | "checking" | "ok" | "denied" | "error"; detail?: string }

export function HubTokenField({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) {
  const [value, setValue] = useState("")
  const [stored, setStored] = useState(false)
  const [probe, setProbe] = useState<Probe>({ state: "idle" })

  useEffect(() => {
    try {
      setStored(!!window.localStorage.getItem(HUB_TOKEN_STORAGE_KEY))
    } catch {
      setStored(false)
    }
  }, [])

  const test = async () => {
    setProbe({ state: "checking" })
    try {
      const r = await fetch("/api/audit/timeline?limit=1", { cache: "no-store" })
      if (r.ok) setProbe({ state: "ok", detail: `HTTP ${r.status}` })
      else if (r.status === 401 || r.status === 403) setProbe({ state: "denied", detail: `HTTP ${r.status}` })
      else setProbe({ state: "error", detail: `HTTP ${r.status}` })
    } catch (e) {
      setProbe({ state: "error", detail: e instanceof Error ? e.message : "network error" })
    }
  }

  const save = async () => {
    const t = value.trim()
    if (!t) return
    try {
      window.localStorage.setItem(HUB_TOKEN_STORAGE_KEY, t)
      setStored(true)
      setValue("")
    } catch {
      setProbe({ state: "error", detail: "localStorage unavailable" })
      return
    }
    await test()
    onSaved?.()
  }

  const clear = () => {
    try {
      window.localStorage.removeItem(HUB_TOKEN_STORAGE_KEY)
      window.sessionStorage.removeItem(HUB_TOKEN_STORAGE_KEY)
    } catch {}
    setStored(false)
    setProbe({ state: "idle" })
  }

  const tone =
    probe.state === "ok" ? "text-emerald-400" : probe.state === "denied" || probe.state === "error" ? "text-red-400" : "text-dark-500"

  return (
    <div className={`border border-dark-300/60 bg-dark-100/40 font-mono ${compact ? "p-3" : "p-4"} space-y-2`} data-testid="hub-token-field">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-widest text-dark-700">Hub API token</span>
        <span className="text-[10px] uppercase tracking-wider text-dark-500">{stored ? "stored in this browser" : "not stored"}</span>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          aria-label="Hub API token"
          placeholder="paste HUB_API_TOKEN (local only)"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-w-0 flex-1 basis-56 border border-dark-300 bg-black px-2 py-1 text-xs text-dark-800 outline-none focus:border-[var(--hub-accent)]"
        />
        <button type="submit" className="border border-dark-300 px-3 py-1 text-[11px] uppercase tracking-wider hover:bg-[var(--hub-accent-soft)]">
          Save
        </button>
        <button type="button" onClick={() => void test()} className="border border-dark-300 px-3 py-1 text-[11px] uppercase tracking-wider hover:bg-[var(--hub-accent-soft)]">
          Test
        </button>
        {stored ? (
          <button type="button" onClick={clear} className="border border-dark-300 px-3 py-1 text-[11px] uppercase tracking-wider hover:bg-red-500/10">
            Clear
          </button>
        ) : null}
      </form>
      <p className={`text-[10px] ${tone}`}>
        {probe.state === "idle" && "Sent only as a Bearer header to same-origin /api/* routes."}
        {probe.state === "checking" && "Checking /api/audit/timeline…"}
        {probe.state === "ok" && `Token accepted (${probe.detail}).`}
        {probe.state === "denied" && `Token rejected (${probe.detail}). Check HUB_API_TOKEN in .env.local.`}
        {probe.state === "error" && `Check failed (${probe.detail}).`}
      </p>
    </div>
  )
}
