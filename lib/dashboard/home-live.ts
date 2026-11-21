/**
 * Home dashboard view-model built only from measured sources:
 *   - GET /api/live/sys        (lib/live/sys.ts — /proc, os, df/free)
 *   - GET /api/heimdall/health (lib/heimdall-health — measured probes)
 *   - GET /api/audit/timeline  (lib/audit/timeline — recorded audit events)
 * Anything that is not available renders as null / an explicit reason. No
 * random or canned values. Replaces the Math.random "Simulate real-time
 * updates" block that used to drive app/page.tsx.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface HomeSysCards {
  available: boolean
  reason: string | null
  cpuPct: number | null
  cpuBasis: string
  memoryPct: number | null
  memoryDetail: string | null
  rxMbps: number | null
  txMbps: number | null
  networkDetail: string | null
  uptime: string | null
  hostname: string | null
  generatedAt: string | null
}

export const EMPTY_SYS_CARDS: HomeSysCards = {
  available: false,
  reason: "loading /api/live/sys",
  cpuPct: null,
  cpuBasis: "",
  memoryPct: null,
  memoryDetail: null,
  rxMbps: null,
  txMbps: null,
  networkDetail: null,
  uptime: null,
  hostname: null,
  generatedAt: null,
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {}
}

/** Map a /api/live/sys JSON body (or an HTTP failure) to card values. */
export function sysCardsFromSnapshot(body: unknown, httpStatus = 200): HomeSysCards {
  const b = obj(body)
  if (httpStatus === 401) return { ...EMPTY_SYS_CARDS, reason: "unauthorized: hub token required for /api/live/sys" }
  if (httpStatus >= 400 || b.ok !== true) {
    const err = typeof b.error === "string" ? b.error : `HTTP ${httpStatus}`
    return { ...EMPTY_SYS_CARDS, reason: `system snapshot unavailable: ${err}` }
  }
  const cpu = obj(b.cpu)
  const mem = obj(b.memory)
  const net = obj(b.network)
  const instant = num(cpu.instantPct)
  const sinceBoot = num(cpu.overallPct)
  const rx = num(net.rxMbps)
  const tx = num(net.txMbps)
  const sampleMs = num(net.sampleMs) ?? 0
  const ifaces = Array.isArray(net.ifaces) ? net.ifaces.length : 0
  const usedMb = num(mem.usedMb)
  const totalMb = num(mem.totalMb)
  return {
    available: true,
    reason: null,
    cpuPct: instant ?? sinceBoot,
    cpuBasis: instant !== null ? "interval sample" : sinceBoot !== null ? "average since boot (first sample)" : "",
    memoryPct: num(mem.pct),
    memoryDetail: usedMb !== null && totalMb !== null ? `${Math.round(usedMb)} / ${Math.round(totalMb)} MB` : null,
    // bandwidth needs two samples; the first poll has sampleMs 0 → unknown, not 0
    rxMbps: sampleMs > 0 ? rx : null,
    txMbps: sampleMs > 0 ? tx : null,
    networkDetail: `${ifaces} interface${ifaces === 1 ? "" : "s"} (excl. lo)`,
    uptime: typeof b.uptimeHuman === "string" ? b.uptimeHuman : null,
    hostname: typeof b.hostname === "string" ? b.hostname : null,
    generatedAt: typeof b.generatedAt === "string" ? b.generatedAt : null,
  }
}

export interface HomeModuleRow {
  name: string
  status: string
  color: "green" | "red" | "yellow" | "gray"
  detail: string
}

/** Map a /api/heimdall/health body to "Active Modules" rows (measured probes only). */
export function moduleRowsFromHealth(body: unknown, httpStatus = 200): { rows: HomeModuleRow[]; reason: string | null } {
  const b = obj(body)
  if (httpStatus >= 400 || b.ok !== true || !Array.isArray(b.services)) {
    return { rows: [], reason: `Heimdall health unavailable (HTTP ${httpStatus})` }
  }
  const rows = (b.services as unknown[]).map((s) => {
    const o = obj(s)
    const status = typeof o.status === "string" ? o.status : "unknown"
    const color: HomeModuleRow["color"] =
      status === "probed" && o.reachable === true ? "green" : status === "offline" ? "red" : status === "not_configured" ? "yellow" : "gray"
    return {
      name: String(o.label || o.id || "service").toUpperCase(),
      status: status === "probed" && o.reachable === true ? "REACHABLE" : status.toUpperCase().replace(/_/g, " "),
      color,
      detail: String(o.error || o.detail || ""),
    }
  })
  return { rows, reason: rows.length ? null : "no services registered with Heimdall health" }
}

export interface HomeActivityRow {
  time: string
  event: string
  type: "info" | "warning" | "success"
}

/** Map a /api/audit/timeline body to "Recent Activity" rows (recorded events only). */
export function activityRowsFromTimeline(
  body: unknown,
  httpStatus = 200,
  limit = 5,
): { rows: HomeActivityRow[]; reason: string | null } {
  const b = obj(body)
  if (httpStatus === 401) return { rows: [], reason: "unauthorized: hub token required for /api/audit/timeline" }
  if (httpStatus >= 400 || b.ok !== true || !Array.isArray(b.entries)) {
    return { rows: [], reason: `audit timeline unavailable (HTTP ${httpStatus})` }
  }
  const rows = (b.entries as unknown[]).slice(0, limit).map((e) => {
    const o = obj(e)
    const ts = typeof o.ts === "string" ? new Date(o.ts) : null
    const time = ts && !Number.isNaN(ts.getTime()) ? ts.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "--:--"
    const sev = String(o.severity || "").toLowerCase()
    const type: HomeActivityRow["type"] =
      o.allowed === false || sev === "high" || sev === "critical" || sev === "medium" ? "warning" : o.allowed === true ? "success" : "info"
    const event = [o.source, o.action, o.detail].filter((x) => typeof x === "string" && x).join(" · ")
    return { time, event: event || "event", type }
  })
  return { rows, reason: rows.length ? null : "no audit events recorded yet" }
}

/** Header/footer status line derived from measured probes — never a canned "all systems operational". */
export function overallStatus(rows: HomeModuleRow[]): string {
  if (!rows.length) return "STATUS: UNKNOWN"
  const up = rows.filter((r) => r.color === "green").length
  return `SERVICES: ${up}/${rows.length} REACHABLE`
}
