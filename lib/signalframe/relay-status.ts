/**
 * ShadowRelay truth-only status model.
 *
 * Every tile has exactly one of five statuses and a stated source. Nothing is
 * shown as ONLINE unless a real check says so. Labels with no backing check
 * (ObfsBridge, MeshRelay, ...) are NOT CONFIGURED + uiOnly, rendered with a
 * neutral indicator — never warning, never online.
 */
import type { WhisperBridgeStatus } from "./whisper-bridge-client"

export type TruthStatus = "ONLINE" | "OFFLINE" | "DEGRADED" | "NOT CONFIGURED" | "UNKNOWN"

export type StatusSource =
  | "health-endpoint:/api/privacy/status"
  | "process-check:/api/privacy/status (Tor TCP connect)"
  | "provider-adapter:/api/privacy/status (proxy agent)"
  | "whispermesh-presence:whisper-bridge-client"
  | "none (UI only)"

export type RelayTile = {
  name: string
  status: TruthStatus
  source: StatusSource
  detail: string
  uiOnly: boolean
}

export type PrivacyEgressLike = {
  mode?: string
  proxyActive?: boolean
  httpProxyConfigured?: boolean
  proxyChainSelected?: boolean
  proxyChainConfigured?: boolean
  torReachable?: boolean
  torDetail?: string
}

export type PrivacyFetch =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ok"; egress?: PrivacyEgressLike }
  | { state: "http-error"; status: number; error?: string }
  | { state: "network-error" }

/** Labels that exist in the UI but have no backing check in this repo. */
export const UI_ONLY_RELAY_LABELS = ["ObfsBridge", "MeshRelay"] as const

/** Indicator tone per status. Neutral for NOT CONFIGURED / UNKNOWN. */
export type IndicatorTone = "online" | "degraded" | "offline" | "neutral"
export function toneFor(status: TruthStatus): IndicatorTone {
  switch (status) {
    case "ONLINE":
      return "online"
    case "DEGRADED":
      return "degraded"
    case "OFFLINE":
      return "offline"
    default:
      return "neutral"
  }
}

const HEALTH: StatusSource = "health-endpoint:/api/privacy/status"

function unknownFromFetch(p: PrivacyFetch): string {
  switch (p.state) {
    case "idle":
      return "not checked yet"
    case "loading":
      return "checking…"
    case "http-error":
      return `privacy status HTTP ${p.status}${p.error ? ` · ${p.error.slice(0, 60)}` : ""}`
    case "network-error":
      return "privacy status unreachable (network)"
    default:
      return "no data"
  }
}

export function deriveRelayTiles(input: {
  privacy: PrivacyFetch
  bridge: WhisperBridgeStatus | null
}): RelayTile[] {
  const { privacy, bridge } = input
  const tiles: RelayTile[] = []
  const egress = privacy.state === "ok" ? privacy.egress : undefined
  const why = unknownFromFetch(privacy)

  // VPN — the endpoint reports the env-declared mode; it does not probe a tunnel.
  if (!egress) {
    tiles.push({ name: "VPN", status: "UNKNOWN", source: HEALTH, detail: why, uiOnly: false })
  } else if (egress.mode === "vpn") {
    tiles.push({
      name: "VPN",
      status: "UNKNOWN",
      source: HEALTH,
      detail: "mode=vpn declared by host env · tunnel not probed",
      uiOnly: false,
    })
  } else {
    tiles.push({ name: "VPN", status: "NOT CONFIGURED", source: HEALTH, detail: `mode=${egress.mode || "unset"}`, uiOnly: false })
  }

  // Tor — real TCP connect check performed server-side.
  const torSrc: StatusSource = "process-check:/api/privacy/status (Tor TCP connect)"
  if (!egress || typeof egress.torReachable !== "boolean") {
    tiles.push({ name: "Tor", status: "UNKNOWN", source: torSrc, detail: why, uiOnly: false })
  } else {
    tiles.push({
      name: "Tor",
      status: egress.torReachable ? "ONLINE" : "OFFLINE",
      source: torSrc,
      detail: egress.torReachable ? "SOCKS TCP connect ok" : (egress.torDetail || "SOCKS TCP connect failed").slice(0, 80),
      uiOnly: false,
    })
  }

  // ProxyChain — provider adapter (proxy agent) state.
  const pxSrc: StatusSource = "provider-adapter:/api/privacy/status (proxy agent)"
  if (!egress) {
    tiles.push({ name: "ProxyChain", status: "UNKNOWN", source: pxSrc, detail: why, uiOnly: false })
  } else if (egress.proxyChainConfigured || (egress.mode === "proxy-chain" && egress.proxyActive)) {
    tiles.push({ name: "ProxyChain", status: "ONLINE", source: pxSrc, detail: "proxy agent active · upstream not latency-probed", uiOnly: false })
  } else if (egress.mode === "proxy-chain" || egress.proxyChainSelected) {
    tiles.push({ name: "ProxyChain", status: "DEGRADED", source: pxSrc, detail: "selected but not configured", uiOnly: false })
  } else {
    tiles.push({
      name: "ProxyChain",
      status: "NOT CONFIGURED",
      source: pxSrc,
      detail: egress.httpProxyConfigured ? "HTTP proxy set · chain mode not selected" : "no proxy",
      uiOnly: false,
    })
  }

  // Localhop — the local server answering the health endpoint is the evidence.
  if (privacy.state === "ok") {
    tiles.push({ name: "Localhop", status: "ONLINE", source: HEALTH, detail: "local server answered health endpoint", uiOnly: false })
  } else if (privacy.state === "http-error") {
    tiles.push({ name: "Localhop", status: "DEGRADED", source: HEALTH, detail: why, uiOnly: false })
  } else if (privacy.state === "network-error") {
    tiles.push({ name: "Localhop", status: "OFFLINE", source: HEALTH, detail: why, uiOnly: false })
  } else {
    tiles.push({ name: "Localhop", status: "UNKNOWN", source: HEALTH, detail: why, uiOnly: false })
  }

  // WhisperMesh — local multi-tab bridge presence (BroadcastChannel + SSE). Not a live mesh.
  const wmSrc: StatusSource = "whispermesh-presence:whisper-bridge-client"
  if (!bridge) {
    tiles.push({ name: "WhisperMesh", status: "UNKNOWN", source: wmSrc, detail: "bridge status not read", uiOnly: false })
  } else if (bridge.channelConnected && bridge.sseConnected) {
    tiles.push({ name: "WhisperMesh", status: "ONLINE", source: wmSrc, detail: "BroadcastChannel + SSE · LOCAL MULTI-TAB · lattice_sync:false", uiOnly: false })
  } else if (bridge.channelConnected || bridge.sseConnected) {
    tiles.push({
      name: "WhisperMesh",
      status: "DEGRADED",
      source: wmSrc,
      detail: `${bridge.channelConnected ? "BroadcastChannel only" : "SSE only"} · LOCAL MULTI-TAB`,
      uiOnly: false,
    })
  } else {
    tiles.push({ name: "WhisperMesh", status: "OFFLINE", source: wmSrc, detail: "no BroadcastChannel / SSE connection", uiOnly: false })
  }

  for (const name of UI_ONLY_RELAY_LABELS) {
    tiles.push({ name, status: "NOT CONFIGURED", source: "none (UI only)", detail: "UI ONLY · no backing check", uiOnly: true })
  }
  return tiles
}
