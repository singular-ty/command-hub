/**
 * Live probes for the local AI stack. Each target is a real socket or HTTP call.
 * Unreachable services come back offline. This module does not invent online.
 *
 * Ollama is not a compose service. The hub container reaches the host daemon at
 * host.docker.internal:11434 unless STACK_HEALTH_OLLAMA_HOST/PORT (or URL) say otherwise.
 * The companion chat API is GET /api/companion/assistant on this hub, not a second process.
 * Whisper is the faster-whisper sidecar (scripts/phone-suite/stt_server.py), default
 * http://172.18.0.1:9310/health via PHONE_STT_URL. WHISPER_LOCAL_URL is a separate
 * voice-bus seat and is not probed here.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import net from "node:net"
import {
  classifyHttpProbe,
  classifyTcpProbe,
  DEFAULT_DEGRADED_MS,
  DEFAULT_TIMEOUT_MS,
  overallStatus,
  type StackStatus,
} from "./classify"

export type StackServiceId = "ollama" | "hub" | "companionChat" | "whisper"

export type ServiceHealth = {
  id: StackServiceId
  label: string
  status: StackStatus
  latencyMs: number | null
  checkedAt: string
  target: string
  detail: string
}

export type StackHealthReport = {
  ok: true
  overall: StackStatus
  checkedAt: string
  degradedLatencyMs: number
  timeoutMs: number
  services: Record<StackServiceId, ServiceHealth>
}

type Source = Record<string, string | undefined>

export type StackHealthTargets = {
  ollamaUrl: string
  hubHost: string
  hubPort: number
  companionUrl: string
  whisperUrl: string
  degradedMs: number
  timeoutMs: number
}

function text(source: Source, key: string): string {
  return source[key]?.trim() ?? ""
}

function positiveInt(raw: string, fallback: number): number {
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

function portOf(raw: string, fallback: number): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback
  return n
}

function hostPort(host: string, port: number): string {
  const h = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host
  return `${h}:${port}`
}

function withTags(base: string): string {
  const trimmed = base.replace(/\/+$/, "")
  return trimmed.endsWith("/api/tags") ? trimmed : `${trimmed}/api/tags`
}

function withHealth(base: string): string {
  const trimmed = base.replace(/\/+$/, "")
  return trimmed.endsWith("/health") ? trimmed : `${trimmed}/health`
}

/** Targets from an explicit env map. Missing keys use the container defaults, not process.env. */
export function stackHealthDefaults(source: Source): StackHealthTargets {
  const ollamaExplicit = text(source, "STACK_HEALTH_OLLAMA_URL")
  const ollamaHost = text(source, "STACK_HEALTH_OLLAMA_HOST") || "host.docker.internal"
  const ollamaPort = text(source, "STACK_HEALTH_OLLAMA_PORT") || "11434"
  const ollamaUrl = ollamaExplicit
    ? withTags(ollamaExplicit)
    : withTags(`http://${hostPort(ollamaHost, portOf(ollamaPort, 11434))}`)

  const hubHost = text(source, "STACK_HEALTH_HUB_HOST") || "127.0.0.1"
  const hubPort = portOf(text(source, "STACK_HEALTH_HUB_PORT") || text(source, "PORT"), 3100)
  const companionExplicit = text(source, "STACK_HEALTH_COMPANION_URL")
  const companionPath = text(source, "STACK_HEALTH_COMPANION_PATH") || "/api/companion/assistant"
  const pathName = companionPath.startsWith("/") ? companionPath : `/${companionPath}`
  const companionUrl = companionExplicit || `http://${hostPort(hubHost, hubPort)}${pathName}`

  const whisperExplicit = text(source, "STACK_HEALTH_WHISPER_URL")
  const phone = text(source, "PHONE_STT_URL")
  const whisperUrl = whisperExplicit
    ? withHealth(whisperExplicit)
    : phone
      ? withHealth(phone)
      : "http://172.18.0.1:9310/health"

  return {
    ollamaUrl,
    hubHost,
    hubPort,
    companionUrl,
    whisperUrl,
    degradedMs: positiveInt(text(source, "STACK_HEALTH_DEGRADED_MS"), DEFAULT_DEGRADED_MS),
    timeoutMs: positiveInt(text(source, "STACK_HEALTH_TIMEOUT_MS"), DEFAULT_TIMEOUT_MS),
  }
}

function processDefaults(): Source {
  return {
    STACK_HEALTH_OLLAMA_URL: process.env.STACK_HEALTH_OLLAMA_URL,
    STACK_HEALTH_OLLAMA_HOST: process.env.STACK_HEALTH_OLLAMA_HOST,
    STACK_HEALTH_OLLAMA_PORT: process.env.STACK_HEALTH_OLLAMA_PORT,
    STACK_HEALTH_HUB_HOST: process.env.STACK_HEALTH_HUB_HOST,
    STACK_HEALTH_HUB_PORT: process.env.STACK_HEALTH_HUB_PORT,
    PORT: process.env.PORT,
    STACK_HEALTH_COMPANION_URL: process.env.STACK_HEALTH_COMPANION_URL,
    STACK_HEALTH_COMPANION_PATH: process.env.STACK_HEALTH_COMPANION_PATH,
    STACK_HEALTH_WHISPER_URL: process.env.STACK_HEALTH_WHISPER_URL,
    STACK_HEALTH_DEGRADED_MS: process.env.STACK_HEALTH_DEGRADED_MS,
    STACK_HEALTH_TIMEOUT_MS: process.env.STACK_HEALTH_TIMEOUT_MS,
    PHONE_STT_URL: process.env.PHONE_STT_URL,
    PHONE_STT_TOKEN: process.env.PHONE_STT_TOKEN,
    HUB_API_TOKEN: process.env.HUB_API_TOKEN,
    OPERATOR_API_TOKEN: process.env.OPERATOR_API_TOKEN,
    HEIMDALL_API_KEY: process.env.HEIMDALL_API_KEY,
  }
}

type HttpHit = {
  httpStatus: number | null
  latencyMs: number
  error: "timeout" | "network" | null
  bodyText: string
}

async function probeHttp(url: string, timeoutMs: number, headers: Record<string, string>): Promise<HttpHit> {
  const started = Date.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: ctrl.signal,
      redirect: "manual",
      cache: "no-store",
    })
    const bodyText = (await res.text().catch(() => "")).slice(0, 65536)
    return { httpStatus: res.status, latencyMs: Date.now() - started, error: null, bodyText }
  } catch (err) {
    const aborted = err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message))
    return {
      httpStatus: null,
      latencyMs: Date.now() - started,
      error: aborted ? "timeout" : "network",
      bodyText: "",
    }
  } finally {
    clearTimeout(timer)
  }
}

function probeTcp(host: string, port: number, timeoutMs: number): Promise<{ ok: boolean; latencyMs: number; error: "timeout" | "network" | null }> {
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    const socket = net.connect({ host, port })
    const finish = (ok: boolean, error: "timeout" | "network" | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve({ ok, latencyMs: Date.now() - started, error })
    }
    const timer = setTimeout(() => finish(false, "timeout"), timeoutMs)
    socket.once("connect", () => finish(true, null))
    socket.once("error", () => finish(false, "network"))
  })
}

function describeHttp(hit: HttpHit, partialReason: string | null, degradedMs: number, timeoutMs: number): string {
  if (hit.error === "timeout") return `timed out after ${timeoutMs} ms`
  if (hit.error === "network" || hit.httpStatus == null) return "unreachable"
  if (partialReason) return partialReason
  if (hit.latencyMs >= degradedMs && hit.httpStatus < 300) {
    return `HTTP ${hit.httpStatus} in ${hit.latencyMs} ms (slow; threshold ${degradedMs} ms)`
  }
  if (hit.httpStatus === 401 || hit.httpStatus === 403) return `HTTP ${hit.httpStatus} auth gate; route is serving`
  if (hit.httpStatus >= 300) return `HTTP ${hit.httpStatus}`
  return `HTTP ${hit.httpStatus} in ${hit.latencyMs} ms`
}

function ollamaPartial(hit: HttpHit): { partial: boolean; reason: string | null } {
  if (hit.httpStatus == null || hit.httpStatus < 200 || hit.httpStatus >= 300) return { partial: false, reason: null }
  try {
    const parsed = JSON.parse(hit.bodyText) as { models?: unknown }
    if (!Array.isArray(parsed.models)) return { partial: true, reason: "reachable but the tags response was not a model list" }
    if (parsed.models.length === 0) return { partial: true, reason: "reachable but no models listed" }
    return { partial: false, reason: null }
  } catch {
    return { partial: true, reason: "reachable but the tags response was not a model list" }
  }
}

function whisperPartial(hit: HttpHit): { partial: boolean; reason: string | null } {
  if (hit.httpStatus == null || hit.httpStatus < 200 || hit.httpStatus >= 300) return { partial: false, reason: null }
  try {
    const parsed = JSON.parse(hit.bodyText) as { ok?: unknown }
    if (parsed && parsed.ok === false) return { partial: true, reason: "reachable but health reported not ok" }
    return { partial: false, reason: null }
  } catch {
    return { partial: true, reason: "reachable but the health response was not JSON" }
  }
}

function bearer(raw: string | undefined): Record<string, string> {
  const value = raw?.trim() ?? ""
  if (!value || value.includes("placeholder")) return {}
  return { authorization: `Bearer ${value}` }
}

function service(
  id: StackServiceId,
  label: string,
  status: StackStatus,
  latencyMs: number | null,
  checkedAt: string,
  target: string,
  detail: string,
): ServiceHealth {
  return { id, label, status, latencyMs, checkedAt, target, detail }
}

export async function collectStackHealth(source?: Source): Promise<StackHealthReport> {
  const cfgSource = source ?? processDefaults()
  const targets = stackHealthDefaults(cfgSource)
  const checkedAt = new Date().toISOString()
  const hubToken = text(cfgSource, "HUB_API_TOKEN") || text(cfgSource, "OPERATOR_API_TOKEN") || text(cfgSource, "HEIMDALL_API_KEY")
  const whisperHeaders = bearer(cfgSource.PHONE_STT_TOKEN)
  const companionHeaders = bearer(hubToken)

  const [ollamaHit, hubHit, companionHit, whisperHit] = await Promise.all([
    probeHttp(targets.ollamaUrl, targets.timeoutMs, {}),
    probeTcp(targets.hubHost, targets.hubPort, targets.timeoutMs),
    probeHttp(targets.companionUrl, targets.timeoutMs, companionHeaders),
    probeHttp(targets.whisperUrl, targets.timeoutMs, whisperHeaders),
  ])

  const ollamaPart = ollamaPartial(ollamaHit)
  const whisperPart = whisperPartial(whisperHit)
  const ollamaStatus = classifyHttpProbe({ ...ollamaHit, partial: ollamaPart.partial, degradedMs: targets.degradedMs })
  const hubStatus = classifyTcpProbe({ ...hubHit, degradedMs: targets.degradedMs })
  const companionStatus = classifyHttpProbe({ ...companionHit, partial: false, degradedMs: targets.degradedMs })
  const whisperStatus = classifyHttpProbe({ ...whisperHit, partial: whisperPart.partial, degradedMs: targets.degradedMs })

  const services: Record<StackServiceId, ServiceHealth> = {
    ollama: service(
      "ollama",
      "Ollama",
      ollamaStatus,
      ollamaHit.latencyMs,
      checkedAt,
      targets.ollamaUrl,
      describeHttp(ollamaHit, ollamaPart.reason, targets.degradedMs, targets.timeoutMs),
    ),
    hub: service(
      "hub",
      "Command Hub",
      hubStatus,
      hubHit.latencyMs,
      checkedAt,
      `tcp://${targets.hubHost}:${targets.hubPort}`,
      hubHit.error === "timeout"
        ? `timed out after ${targets.timeoutMs} ms`
        : hubHit.ok
          ? hubHit.latencyMs >= targets.degradedMs
            ? `accepted in ${hubHit.latencyMs} ms (slow; threshold ${targets.degradedMs} ms)`
            : `accepted in ${hubHit.latencyMs} ms`
          : "unreachable",
    ),
    companionChat: service(
      "companionChat",
      "Companion chat API",
      companionStatus,
      companionHit.latencyMs,
      checkedAt,
      targets.companionUrl,
      describeHttp(companionHit, null, targets.degradedMs, targets.timeoutMs),
    ),
    whisper: service(
      "whisper",
      "Whisper speech-to-text",
      whisperStatus,
      whisperHit.latencyMs,
      checkedAt,
      targets.whisperUrl,
      describeHttp(whisperHit, whisperPart.reason, targets.degradedMs, targets.timeoutMs),
    ),
  }

  return {
    ok: true,
    overall: overallStatus({
      ollama: services.ollama.status,
      hub: services.hub.status,
      companionChat: services.companionChat.status,
      whisper: services.whisper.status,
    }),
    checkedAt,
    degradedLatencyMs: targets.degradedMs,
    timeoutMs: targets.timeoutMs,
    services,
  }
}
