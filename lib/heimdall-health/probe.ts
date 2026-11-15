/**
 * Live probes of hub services and local Ollama. Never invents ONLINE.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { probeRuntime, type ProbeHooks } from "@/lib/compute-fabric/probe"
import { teamBusStatus } from "@/lib/signalframe/team-bus"
import { DEFAULT_OLLAMA } from "@/lib/compute-fabric/probe"
import { DEFAULT_HEARTBEAT_TTL_MS, heartbeatTtlMs } from "@/lib/compute-fabric/nodes"
import type { ServiceId, ServiceProbe, ServiceStatus } from "./types"

export interface HealthHooks extends ProbeHooks {
  vaultFetch?: (url: string, timeoutMs: number) => Promise<{ ok: boolean; status: number | null; error?: string; latencyMs: number }>
  busStatus?: () => { ok: boolean; count: number; store: string }
  pid?: () => number
  uptimeSec?: () => number
}

export const HEALTH_TTL_DEFAULT = DEFAULT_HEARTBEAT_TTL_MS

function stamp(
  id: ServiceId,
  label: string,
  status: ServiceStatus,
  now: number,
  ttl: number,
  extra: Partial<Pick<ServiceProbe, "latencyMs" | "detail" | "error" | "lastHeartbeatAt" | "heartbeatExpiresAt">> = {},
): ServiceProbe {
  const reachable = status === "probed"
  const beat = extra.lastHeartbeatAt ?? (status === "not_configured" ? null : now)
  return {
    id,
    label,
    status,
    reachable,
    lastHeartbeatAt: beat,
    heartbeatExpiresAt: extra.heartbeatExpiresAt ?? (beat != null ? beat + ttl : null),
    latencyMs: extra.latencyMs ?? null,
    detail: extra.detail ?? "",
    error: extra.error ?? null,
  }
}

export function applyServiceExpiry(probe: ServiceProbe, now: number, ttl: number): ServiceProbe {
  if (probe.status === "not_configured") return probe
  const beat = probe.lastHeartbeatAt
  if (beat == null) return { ...probe, status: "unknown", reachable: false }
  if (now <= beat + ttl) return probe
  return {
    ...probe,
    status: "offline",
    reachable: false,
    heartbeatExpiresAt: beat + ttl,
    detail: `offline — last heartbeat at ${beat}, TTL ${ttl} ms expired`,
  }
}

export async function probeHubProcess(hooks?: HealthHooks, now = Date.now(), ttl = HEALTH_TTL_DEFAULT): Promise<ServiceProbe> {
  const pid = hooks?.pid ? hooks.pid() : process.pid
  const up = hooks?.uptimeSec ? hooks.uptimeSec() : process.uptime()
  return stamp("hub-process", "Command Hub process", "probed", now, ttl, {
    latencyMs: 0,
    detail: `pid ${pid}, uptime ${Math.round(up)}s (this process is running because this probe executed)`,
  })
}

export async function probeOllamaService(hooks?: HealthHooks, now = Date.now(), ttl = HEALTH_TTL_DEFAULT): Promise<ServiceProbe> {
  const env = hooks?.env ?? process.env
  const base = (env.OLLAMA_BASE_URL?.trim() || env.LOCAL_LLM_BASE_URL?.trim() || DEFAULT_OLLAMA).replace(/\/+$/, "")
  const ep = await probeRuntime("ollama", base, "OLLAMA_BASE_URL", hooks)
  if (!ep.reachable) {
    return stamp("ollama", "Local Ollama", "offline", now, ttl, {
      latencyMs: ep.latencyMs,
      detail: `probed ${base}`,
      error: ep.error,
      lastHeartbeatAt: now,
    })
  }
  return stamp("ollama", "Local Ollama", "probed", now, ttl, {
    latencyMs: ep.latencyMs,
    detail: `${base} reachable; models: ${ep.models.join(", ") || "none listed"}`,
  })
}

export async function probeSignalFrameBus(hooks?: HealthHooks, now = Date.now(), ttl = HEALTH_TTL_DEFAULT): Promise<ServiceProbe> {
  try {
    const status = hooks?.busStatus ? hooks.busStatus() : teamBusStatus()
    return stamp("signalframe-bus", "SignalFrame / WhisperMesh bus", "probed", now, ttl, {
      latencyMs: 0,
      detail: `local store ${status.store} · ${status.count} messages (local bus, not a live mesh)`,
    })
  } catch (err) {
    return stamp("signalframe-bus", "SignalFrame / WhisperMesh bus", "offline", now, ttl, {
      error: err instanceof Error ? err.message : String(err),
      detail: "bus status threw",
    })
  }
}

export async function probeComputeFabric(hooks?: HealthHooks, now = Date.now(), ttl = HEALTH_TTL_DEFAULT): Promise<ServiceProbe> {
  try {
    const { listNodes, LOCAL_NODE_ID } = await import("@/lib/compute-fabric/nodes")
    const nodes = await listNodes(hooks)
    const local = nodes.find((n) => n.id === LOCAL_NODE_ID)
    return stamp("compute-fabric", "Compute fabric registry", "probed", now, ttl, {
      latencyMs: 0,
      detail: `${nodes.length} active node(s); local reachability=${local?.reachability ?? "missing"}`,
    })
  } catch (err) {
    return stamp("compute-fabric", "Compute fabric registry", "offline", now, ttl, {
      error: err instanceof Error ? err.message : String(err),
      detail: "registry threw",
    })
  }
}

export async function probeGhostlightVault(hooks?: HealthHooks, now = Date.now(), ttl = HEALTH_TTL_DEFAULT): Promise<ServiceProbe> {
  const env = hooks?.env ?? process.env
  const base = (env.GHOSTLIGHT_VAULT_URL?.trim() || "http://127.0.0.1:8765").replace(/\/+$/, "")
  const started = Date.now()
  const fetcher =
    hooks?.vaultFetch ??
    (async (url: string, timeoutMs: number) => {
      const r = hooks?.fetchJson ? await hooks.fetchJson(url, timeoutMs) : await defaultVaultGet(url, timeoutMs)
      return { ok: r.ok, status: r.status, error: r.error, latencyMs: r.latencyMs }
    })
  const result = await fetcher(`${base}/health`, 2000)
  const latencyMs = result.latencyMs ?? Date.now() - started
  if (!result.ok) {
    return stamp("ghostlight-vault", "Ghostlight Vault", "offline", now, ttl, {
      latencyMs,
      detail: `probed ${base}/health`,
      error: result.error || (result.status != null ? `http ${result.status}` : "unreachable"),
    })
  }
  return stamp("ghostlight-vault", "Ghostlight Vault", "probed", now, ttl, {
    latencyMs,
    detail: `${base}/health reachable`,
  })
}

async function defaultVaultGet(url: string, timeoutMs: number) {
  const { defaultFetchJson } = await import("@/lib/compute-fabric/probe")
  return defaultFetchJson(url, timeoutMs)
}

export async function probeAllServices(hooks?: HealthHooks): Promise<ServiceProbe[]> {
  const now = hooks?.now ? hooks.now() : Date.now()
  const ttl = heartbeatTtlMs(hooks?.env ?? process.env)
  const list = await Promise.all([
    probeHubProcess(hooks, now, ttl),
    probeOllamaService(hooks, now, ttl),
    probeSignalFrameBus(hooks, now, ttl),
    probeComputeFabric(hooks, now, ttl),
    probeGhostlightVault(hooks, now, ttl),
  ])
  return list.map((s) => applyServiceExpiry(s, now, ttl))
}
