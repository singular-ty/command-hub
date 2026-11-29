"use client"

import { useEffect, useState } from "react"

type StackStatus = "online" | "degraded" | "offline"
type Phase = StackStatus | "checking"

type Report = {
  ok?: boolean
  overall?: string
  checkedAt?: string
  services?: Record<string, { status?: string }>
}

const POLL_MS = 15_000

const COLOR: Record<Phase, string> = {
  online: "#8fbfa8",
  degraded: "#d4b483",
  offline: "var(--ghost-danger)",
  checking: "var(--ghost-faint)",
}

function isStatus(value: string | undefined): value is StackStatus {
  return value === "online" || value === "degraded" || value === "offline"
}

/**
 * Header light for GET /api/health. Starts as "checking" and only shows
 * online / degraded / offline after a real response. A failed fetch is offline.
 */
export function StackHealthIndicator() {
  const [phase, setPhase] = useState<Phase>("checking")
  const [checkedAt, setCheckedAt] = useState<string | null>(null)
  const [title, setTitle] = useState("Checking local stack")

  useEffect(() => {
    const ctrl = new AbortController()
    let stop = false

    const tick = async () => {
      try {
        const res = await fetch("/api/health", { cache: "no-store", signal: ctrl.signal })
        const body = (await res.json()) as Report
        if (stop) return
        if (!res.ok || !isStatus(body.overall)) {
          setPhase("offline")
          setCheckedAt(null)
          setTitle("Health endpoint did not return a stack status")
          return
        }
        setPhase(body.overall)
        setCheckedAt(typeof body.checkedAt === "string" ? body.checkedAt : null)
        const parts = body.services
          ? Object.entries(body.services).map(([id, row]) => `${id} ${row.status ?? "offline"}`)
          : []
        setTitle(parts.join(" · ") || body.overall)
      } catch (err) {
        if (stop || (err instanceof Error && err.name === "AbortError")) return
        setPhase("offline")
        setCheckedAt(null)
        setTitle("Health endpoint unreachable")
      }
    }

    void tick()
    const id = setInterval(() => void tick(), POLL_MS)
    return () => {
      stop = true
      ctrl.abort()
      clearInterval(id)
    }
  }, [])

  const when = checkedAt ? new Date(checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"

  return (
    <span
      className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[color:var(--ghost-dim)]"
      title={title}
      data-testid="stack-health"
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden
        className="inline-block h-1.5 w-1.5 rounded-full"
        style={{ background: COLOR[phase], boxShadow: phase === "online" ? "0 0 6px #8fbfa8" : "none" }}
      />
      {phase}
      <span className="normal-case tracking-normal text-[color:var(--ghost-faint)]">{when}</span>
    </span>
  )
}
