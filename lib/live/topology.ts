/**
 * Real local network topology for the terminal `netmap` view
 * (components/terminal/network-map.tsx).
 *
 * Sources on the hub host (argv only):
 *   /proc/net/dev        per-interface rx/tx byte counters (+ rate vs previous call)
 *   ip -j addr           interface addresses / state
 *   ip -j route          default gateway
 *   ip -j neigh          neighbor table (ARP/NDP); fallback /proc/net/arp
 *   IDS ring             recorded medium+ detections (threats view)
 * Positions are a deterministic layout, not data. No random status or traffic.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import os from "os"
import { runFile } from "./exec"
import { buildIdsStatus } from "@/lib/security/ids-status"

export interface IfaceCounters {
  name: string
  rxBytes: number
  txBytes: number
  rxMbps: number | null
  txMbps: number | null
  addrs: string[]
  state: string | null
}

export interface Neighbor {
  ip: string
  dev: string
  mac: string | null
  state: string
}

export interface TopoNode {
  id: string
  type: "server" | "client" | "router" | "firewall" | "threat"
  x: number
  y: number
  name: string
  status: "normal" | "warning" | "critical"
  detail: string
}

export interface TopoLink {
  source: string
  target: string
  status: "normal" | "warning" | "critical"
  /** measured Mbps on the interface the link uses (null until a second sample) */
  traffic?: number
  label?: string
}

export function parseProcNetDev(raw: string): Array<{ name: string; rxBytes: number; txBytes: number }> {
  const out: Array<{ name: string; rxBytes: number; txBytes: number }> = []
  for (const line of raw.split("\n").slice(2)) {
    const parts = line.trim().split(/[:\s]+/).filter(Boolean)
    if (parts.length < 10) continue
    out.push({ name: parts[0], rxBytes: Number(parts[1]) || 0, txBytes: Number(parts[9]) || 0 })
  }
  return out
}

/** /proc/net/arp fallback: IP address, HW type, Flags, HW address, Mask, Device */
export function parseProcNetArp(raw: string): Neighbor[] {
  return raw
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c.length >= 6)
    .map((c) => ({ ip: c[0], dev: c[5], mac: c[3] === "00:00:00:00:00:00" ? null : c[3], state: c[2] === "0x2" ? "REACHABLE" : c[2] === "0x0" ? "INCOMPLETE" : `FLAGS_${c[2]}` }))
}

export function parseIpNeighJson(raw: string): Neighbor[] {
  try {
    const arr = JSON.parse(raw) as Array<{ dst?: string; dev?: string; lladdr?: string; state?: string[] }>
    return arr
      .filter((n) => n.dst)
      .map((n) => ({ ip: n.dst!, dev: n.dev || "?", mac: n.lladdr || null, state: (n.state || ["UNKNOWN"]).join(",") }))
  } catch {
    return []
  }
}

export function neighborStatus(state: string): TopoNode["status"] {
  if (/FAILED/i.test(state)) return "critical"
  if (/INCOMPLETE|PROBE|UNKNOWN/i.test(state)) return "warning"
  return "normal"
}

const prevCounters = new Map<string, { at: number; rx: number; tx: number }>()

function withRates(rows: Array<{ name: string; rxBytes: number; txBytes: number }>, now: number) {
  return rows.map((r) => {
    const prev = prevCounters.get(r.name)
    prevCounters.set(r.name, { at: now, rx: r.rxBytes, tx: r.txBytes })
    const dt = prev ? (now - prev.at) / 1000 : 0
    const ok = prev && dt > 0.2 && dt < 300 && r.rxBytes >= prev.rx && r.txBytes >= prev.tx
    return {
      ...r,
      rxMbps: ok ? Number((((r.rxBytes - prev!.rx) * 8) / dt / 1e6).toFixed(3)) : null,
      txMbps: ok ? Number((((r.txBytes - prev!.tx) * 8) / dt / 1e6).toFixed(3)) : null,
    }
  })
}

export interface TopologyInput {
  hostname: string
  ifaces: IfaceCounters[]
  gateway: { ip: string; dev: string } | null
  neighbors: Neighbor[]
  threats: Array<{ id: string; severity: string; source: string; message: string }>
}

/** Deterministic layout of real entities. */
export function buildTopology(input: TopologyInput, type: "topology" | "threats" | "traffic") {
  const nodes: TopoNode[] = []
  const links: TopoLink[] = []
  const ifaceByName = new Map(input.ifaces.map((i) => [i.name, i]))
  const hostAddrs = input.ifaces.filter((i) => i.name !== "lo").flatMap((i) => i.addrs)
  nodes.push({ id: "host", type: "server", x: 50, y: 55, name: input.hostname, status: "normal", detail: `this hub host · ${hostAddrs.join(", ") || "no addresses"}` })
  const mbps = (dev: string) => {
    const i = ifaceByName.get(dev)
    return i && i.rxMbps !== null && i.txMbps !== null ? Number((i.rxMbps + i.txMbps).toFixed(3)) : undefined
  }
  if (input.gateway) {
    nodes.push({ id: "gateway", type: "router", x: 50, y: 15, name: `gateway ${input.gateway.ip}`, status: "normal", detail: `default route via ${input.gateway.dev}` })
    links.push({ source: "host", target: "gateway", status: "normal", traffic: mbps(input.gateway.dev), label: input.gateway.dev })
  }
  const others = input.neighbors.filter((n) => n.ip !== input.gateway?.ip).slice(0, 16)
  others.forEach((n, i) => {
    const angle = Math.PI * (0.15 + (0.7 * (i + 0.5)) / Math.max(1, others.length))
    nodes.push({
      id: `n-${n.ip}`,
      type: "client",
      x: Number((50 + 40 * Math.cos(Math.PI - angle)).toFixed(1)),
      y: Number((55 + 35 * Math.sin(angle)).toFixed(1)),
      name: n.ip,
      status: neighborStatus(n.state),
      detail: `${n.mac || "no MAC"} · ${n.state} · ${n.dev}`,
    })
    links.push({ source: "host", target: `n-${n.ip}`, status: neighborStatus(n.state), traffic: mbps(n.dev), label: n.dev })
  })
  if (input.gateway) {
    const gw = input.neighbors.find((n) => n.ip === input.gateway!.ip)
    if (gw) {
      const node = nodes.find((x) => x.id === "gateway")!
      node.status = neighborStatus(gw.state)
      node.detail += ` · ${gw.mac || "no MAC"} · ${gw.state}`
    }
  }
  if (type === "threats") {
    input.threats.slice(0, 5).forEach((t, i) => {
      const sev = t.severity.toLowerCase()
      nodes.push({
        id: `t-${t.id}`,
        type: "threat",
        x: 12 + i * 19,
        y: 90,
        name: `${t.source}`,
        status: sev === "critical" || sev === "high" ? "critical" : "warning",
        detail: t.message,
      })
      links.push({ source: `t-${t.id}`, target: "host", status: sev === "critical" || sev === "high" ? "critical" : "warning" })
    })
  }
  return { nodes, links }
}

export async function getTopology(type: "topology" | "threats" | "traffic" = "topology") {
  const now = Date.now()
  let devRaw = ""
  try {
    devRaw = fs.readFileSync("/proc/net/dev", "utf8")
  } catch {
    devRaw = ""
  }
  const [addr, route, neigh] = await Promise.all([
    runFile("ip", ["-j", "addr"], { timeoutMs: 3000, maxOut: 64_000 }),
    runFile("ip", ["-j", "route"], { timeoutMs: 3000, maxOut: 32_000 }),
    runFile("ip", ["-j", "neigh"], { timeoutMs: 3000, maxOut: 32_000 }),
  ])
  const addrMap = new Map<string, { addrs: string[]; state: string | null }>()
  try {
    for (const a of JSON.parse(addr.stdout || "[]") as Array<{ ifname: string; operstate?: string; addr_info?: Array<{ local?: string; prefixlen?: number }> }>) {
      addrMap.set(a.ifname, { addrs: (a.addr_info || []).filter((x) => x.local).map((x) => `${x.local}/${x.prefixlen}`), state: a.operstate || null })
    }
  } catch {
    /* ip -j unavailable */
  }
  const ifaces: IfaceCounters[] = withRates(parseProcNetDev(devRaw), now).map((r) => ({
    ...r,
    addrs: addrMap.get(r.name)?.addrs || [],
    state: addrMap.get(r.name)?.state || null,
  }))
  let gateway: { ip: string; dev: string } | null = null
  try {
    const d = (JSON.parse(route.stdout || "[]") as Array<{ dst?: string; gateway?: string; dev?: string }>).find((r) => r.dst === "default" && r.gateway)
    if (d) gateway = { ip: d.gateway!, dev: d.dev || "?" }
  } catch {
    /* ignore */
  }
  let neighbors = parseIpNeighJson(neigh.stdout || "")
  let neighborSource = "ip -j neigh"
  if (!neigh.ok) {
    try {
      neighbors = parseProcNetArp(fs.readFileSync("/proc/net/arp", "utf8"))
      neighborSource = "/proc/net/arp"
    } catch {
      neighborSource = "unavailable"
    }
  }
  let threats: TopologyInput["threats"] = []
  try {
    threats = buildIdsStatus()
      .events.filter((e) => ["critical", "high", "medium"].includes(String(e.severity)))
      .map((e) => ({ id: e.id, severity: String(e.severity), source: e.source, message: e.message }))
  } catch {
    threats = []
  }
  const input: TopologyInput = { hostname: os.hostname(), ifaces, gateway, neighbors, threats }
  const { nodes, links } = buildTopology(input, type)
  return {
    ok: true as const,
    live: true,
    backend: `/proc/net/dev + ip -j addr/route + ${neighborSource} + IDS ring`,
    generatedAt: new Date(now).toISOString(),
    type,
    hostname: input.hostname,
    ifaces,
    gateway,
    neighbors,
    threatsRecorded: threats.length,
    nodes,
    links,
    note: ifaces.some((i) => i.rxMbps !== null) ? null : "Interface rates need a second sample (refresh in a few seconds).",
  }
}
