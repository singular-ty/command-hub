"use client"

/**
 * Live panels for the terminal `status` and `network` commands
 * (components/terminal/command-executor.tsx). Values come from
 * /api/live/sys, /api/live/topology, /api/live/net and /api/security/ids/status;
 * anything unavailable shows "—" with the reason.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { useEffect, useState } from "react"
import { ProgressBar } from "../ui/progress-bar"
import { Badge } from "../ui/badge"

function useOnce<T>(url: string): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  useEffect(() => {
    let cancelled = false
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (cancelled) return
        if (r.status >= 400 || !body.ok) setState({ data: null, error: body.error || `HTTP ${r.status}` })
        else setState({ data: body as T, error: null })
      })
      .catch((e) => !cancelled && setState({ data: null, error: e instanceof Error ? e.message : "network error" }))
    return () => {
      cancelled = true
    }
  }, [url])
  return state
}

interface Sys {
  hostname: string
  generatedAt: string
  uptimeHuman: string
  cpu: { overallPct: number; instantPct: number | null; cores: number[]; model: string; count: number }
  memory: { totalMb: number; usedMb: number; availableMb: number; pct: number }
  disk: { totalBytes: number; usedBytes: number; pct: number }
  network: { rxMbps: number; txMbps: number; sampleMs: number }
  thermal: Array<{ zone: string; type: string; celsius: number }>
}

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`

export function LiveStatusPanel({ system }: { system: "all" | "cpu" | "memory" }) {
  const sys = useOnce<Sys>("/api/live/sys")
  const ids = useOnce<{ events: Array<{ severity: string }> }>("/api/security/ids/status")
  if (!sys.data) return <div className="text-dark-600">{sys.error ? `System snapshot unavailable: ${sys.error}` : "Reading /api/live/sys…"}</div>
  const s = sys.data
  const cpuPct = s.cpu.instantPct ?? s.cpu.overallPct
  if (system === "cpu") {
    return (
      <div className="space-y-2">
        <div className="font-bold">CPU Status ({s.hostname}):</div>
        <ProgressBar value={cpuPct} max={100} label="Overall Usage" showValue variant="default" size="md" />
        <div className="grid grid-cols-2 gap-2 mt-2">
          {s.cpu.cores.slice(0, 16).map((c, i) => (
            <div key={i}>
              <div className="text-xs text-dark-600">Core {i + 1} (since boot)</div>
              <ProgressBar value={c} max={100} size="sm" variant="default" />
            </div>
          ))}
        </div>
        <div className="mt-2 text-xs text-dark-600">
          <div>Model: {s.cpu.model} × {s.cpu.count}</div>
          <div>Temperature: {s.thermal[0] ? `${s.thermal[0].celsius}°C (${s.thermal[0].type})` : "— (no thermal sysfs)"}</div>
        </div>
      </div>
    )
  }
  if (system === "memory") {
    return (
      <div className="space-y-2">
        <div className="font-bold">Memory Status ({s.hostname}):</div>
        <ProgressBar value={s.memory.pct} max={100} label="Memory Usage" showValue variant="default" size="md" />
        <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
          <div className="flex justify-between"><span className="text-dark-600">Total:</span><span>{gb(s.memory.totalMb)}</span></div>
          <div className="flex justify-between"><span className="text-dark-600">Available:</span><span>{gb(s.memory.availableMb)}</span></div>
          <div className="flex justify-between"><span className="text-dark-600">Used:</span><span>{gb(s.memory.usedMb)}</span></div>
        </div>
      </div>
    )
  }
  const counts = (ids.data?.events || []).reduce<Record<string, number>>((m, e) => ({ ...m, [e.severity]: (m[e.severity] || 0) + 1 }), {})
  return (
    <div className="space-y-3">
      <div className="font-bold">System Status ({s.hostname}):</div>
      <div className="space-y-2">
        <Row label="CPU Usage" value={`${cpuPct}%`} note={s.cpu.instantPct === null ? "since boot" : "interval"} />
        <Row label="Memory Usage" value={`${s.memory.pct}%`} note={`${gb(s.memory.usedMb)} / ${gb(s.memory.totalMb)}`} />
        <Row label="Storage (/)" value={`${s.disk.pct}%`} note={`${(s.disk.usedBytes / 1e9).toFixed(1)} / ${(s.disk.totalBytes / 1e9).toFixed(1)} GB`} />
        <Row
          label="Network"
          value={s.network.sampleMs > 0 ? `↓${s.network.rxMbps} ↑${s.network.txMbps} Mb/s` : "—"}
          note={s.network.sampleMs > 0 ? "measured" : "needs a second sample"}
        />
        <Row label="Consciousness Field" value="not measured" note="no defined metric" />
        <Row label="Uptime" value={s.uptimeHuman} />
        <Row label="Snapshot" value={new Date(s.generatedAt).toLocaleString()} />
      </div>
      <div>
        <div className="font-bold mb-1">IDS detections (recorded):</div>
        {ids.data ? (
          <div className="flex space-x-2">
            {["critical", "high", "medium", "low", "info"].map((k) => (
              <Badge key={k} variant="outline">
                {counts[k] || 0} {k}
              </Badge>
            ))}
          </div>
        ) : (
          <div className="text-xs text-dark-600">{ids.error ? `IDS unavailable: ${ids.error}` : "Reading IDS…"}</div>
        )}
      </div>
    </div>
  )
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}:</span>
      <span className="flex items-center">
        <span className="mr-2">{value}</span>
        {note && <Badge variant="outline">{note}</Badge>}
      </span>
    </div>
  )
}

interface Topo {
  ifaces: Array<{ name: string; addrs: string[]; state: string | null; rxMbps: number | null; txMbps: number | null }>
  gateway: { ip: string; dev: string } | null
  neighbors: Array<{ ip: string }>
}

export function LiveNetworkPanel() {
  const topo = useOnce<Topo>("/api/live/topology?type=topology")
  const net = useOnce<{ activeConnections: number; listening: number; established: number }>("/api/live/net")
  if (!topo.data) return <div className="text-dark-600">{topo.error ? `Topology unavailable: ${topo.error}` : "Reading /api/live/topology…"}</div>
  const t = topo.data
  const ifaces = t.ifaces.filter((i) => i.name !== "lo")
  return (
    <div className="space-y-2">
      <div className="font-bold">Network Status:</div>
      <div className="space-y-1">
        {ifaces.map((i) => (
          <Row key={i.name} label={`Interface ${i.name}`} value={i.addrs.join(", ") || "no address"} note={i.state || "?"} />
        ))}
        <Row label="Gateway" value={t.gateway ? `${t.gateway.ip} via ${t.gateway.dev}` : "none"} />
        <Row label="Neighbors" value={String(t.neighbors.length)} note="ip neigh" />
        <Row
          label="Sockets"
          value={net.data ? `${net.data.activeConnections} (${net.data.listening} listening, ${net.data.established} established)` : "—"}
          note={net.error ? `unavailable: ${net.error}` : "ss"}
        />
        <Row label="Consciousness Field" value="not measured" note="no defined metric" />
      </div>
    </div>
  )
}
