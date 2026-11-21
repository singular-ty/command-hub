"use client"

import { useEffect, useState } from "react"
import { TechPanel } from "../ui/tech-panel"
import { Badge } from "../ui/badge"
import { DataDisplay } from "../ui/data-display"

type NetSnapshot = {
  ok?: boolean
  error?: string
  bandwidthMbps?: number
  activeConnections?: number
  established?: number
  packetLossMeasured?: boolean
  packetLossPct?: number
  latencyMs?: number | null
  firewall?: { active?: boolean; label?: string }
  generatedAt?: string
}

/** Live host network numbers from GET /api/live/net (ss + ip + nft/iptables). No invented values. */
export function NetworkStatus() {
  const [snap, setSnap] = useState<NetSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const r = await fetch("/api/live/net", { cache: "no-store" })
        const d = (await r.json()) as NetSnapshot
        if (cancelled) return
        if (!r.ok || d.ok === false) throw new Error(d.error || `HTTP ${r.status}`)
        setSnap(d)
        setError(null)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    }
    void load()
    const t = setInterval(load, 10_000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [])

  const fw = snap?.firewall
  return (
    <TechPanel
      borderAccent
      title="Network Status"
      cornerAccent
      actions={
        <Badge variant={error ? "danger" : fw?.active ? "success" : "warning"}>
          {error ? "UNAVAILABLE" : snap ? fw?.label || "FIREWALL UNKNOWN" : "LOADING"}
        </Badge>
      }
    >
      {error ? (
        <p className="text-sm text-red-400 font-mono">Live network data unavailable: {error}</p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <DataDisplay label="Bandwidth (rx+tx)" value={snap?.bandwidthMbps ?? "—"} unit="Mbps" />
          <DataDisplay
            label="Sockets"
            value={snap?.activeConnections ?? "—"}
            trendValue={snap ? `${snap.established ?? 0} established` : undefined}
          />
          <DataDisplay
            label="Packet Loss"
            value={snap?.packetLossMeasured ? (snap.packetLossPct ?? "—") : "not measured"}
            unit={snap?.packetLossMeasured ? "%" : undefined}
          />
          <DataDisplay
            label="Loopback connect"
            value={snap?.latencyMs ?? "—"}
            unit={snap?.latencyMs != null ? "ms" : undefined}
          />
        </div>
      )}
      <p className="mt-2 text-[10px] text-dark-600 font-mono">Source: /api/live/net (live host){snap?.generatedAt ? ` · ${new Date(snap.generatedAt).toLocaleTimeString()}` : ""}</p>
    </TechPanel>
  )
}
