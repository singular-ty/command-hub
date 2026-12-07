"use client"

import { useEffect, useState, useCallback } from "react"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { ChevronDown, ChevronRight, Shield, Globe, Zap, Eye, Settings, RefreshCw } from "lucide-react"
import type { FrameMetadata } from "@/types/signalframe"
import { formatTimestamp } from "@/lib/signalframe/timestamps"
import { deriveRelayTiles, toneFor, type PrivacyFetch, type TruthStatus } from "@/lib/signalframe/relay-status"
import { getWhisperBridgeStatus, type WhisperBridgeStatus } from "@/lib/signalframe/whisper-bridge-client"

/** Non-pulsing truth dot. Neutral (hollow) for NOT CONFIGURED / UNKNOWN — never implies a measured state. */
function TruthDot({ status }: { status: TruthStatus }) {
  const tone = toneFor(status)
  const cls =
    tone === "online"
      ? "bg-green-500"
      : tone === "degraded"
        ? "bg-yellow-500"
        : tone === "offline"
          ? "bg-red-500"
          : "border border-dark-500 bg-transparent"
  return <span aria-label={status} data-truth-status={status} className={`inline-block h-2 w-2 rounded-full ${cls}`} />
}

interface ShadowRelayProps {
  frameId: string
  metadata: FrameMetadata
}

type PrivacyEgress = {
  mode: string
  proxyActive: boolean
  httpProxyConfigured: boolean
  proxyChainSelected?: boolean
  proxyChainConfigured?: boolean
  proxyChainHonesty?: string
  torSocks: string
  torReachable: boolean
  torDetail: string
  note: string
}

type PrivacyStatusPayload = {
  ok?: boolean
  fortress?: string
  hold?: string
  egress?: PrivacyEgress
  encryption?: {
    available: boolean
    persistFlag: boolean
    keyFingerprint: string | null
  }
  telemetry?: {
    analytics: string
    bodyLogging: string
    consoleBodies: boolean
  }
  checkedAt?: string
  error?: string
}

export function ShadowRelay({ frameId, metadata }: ShadowRelayProps) {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    status: true,
    diagnostics: false,
    config: false,
    threats: false,
    profiles: false,
  })
  const [privacy, setPrivacy] = useState<PrivacyStatusPayload | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [privacyFetch, setPrivacyFetch] = useState<PrivacyFetch>({ state: "idle" })
  const [bridge, setBridge] = useState<WhisperBridgeStatus | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    setPrivacyFetch({ state: "loading" })
    try {
      setBridge(getWhisperBridgeStatus())
    } catch {
      setBridge(null)
    }
    try {
      const res = await fetch("/api/privacy/status")
      const data = (await res.json().catch(() => ({}))) as PrivacyStatusPayload
      if (!res.ok || data?.ok === false) {
        setLoadError(data?.error || res.statusText || "privacy status failed")
        setPrivacy(null)
        setPrivacyFetch({ state: "http-error", status: res.status, error: data?.error })
      } else {
        setPrivacy(data)
        setPrivacyFetch({ state: "ok", egress: data.egress })
      }
    } catch {
      setLoadError("network error fetching /api/privacy/status")
      setPrivacy(null)
      setPrivacyFetch({ state: "network-error" })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, frameId])

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }))
  }

  const egress = privacy?.egress
  const mode = egress?.mode || "unknown"
  const tiles = deriveRelayTiles({ privacy: privacyFetch, bridge })

  return (
    <div className="h-full overflow-y-auto bg-dark-100/20 border-l border-dark-300/30">
      <div className="p-3 border-b border-dark-300/30">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-mono text-xs uppercase tracking-wider text-dark-800 mb-1">SHADOWRELAY</div>
            <div className="text-xs text-dark-600">Privacy Fortress egress (live status)</div>
          </div>
          <TechButton variant="outline" size="sm" onClick={() => void refresh()} disabled={loading} className="text-xs">
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          </TechButton>
        </div>
        {privacy?.hold && (
          <div className="mt-1 text-[10px] font-mono text-dark-500">{privacy.hold} · lattice_sync: false</div>
        )}
        <div className="mt-1 text-[10px] font-mono text-sky-400/80">
          LOCAL MULTI-TAB · BroadcastChannel + SSE · not LIVE MESH
        </div>
      </div>

      <div className="p-3 space-y-3">
        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm p-2 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-dark-600">Egress mode</span>
            <Badge variant={!egress ? "outline" : mode === "direct" ? "warning" : "success"} className="text-xs uppercase">
              {loading ? "…" : egress ? mode : "UNKNOWN"}
            </Badge>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-dark-600">HTTP proxy configured</span>
            <Badge variant={egress?.httpProxyConfigured ? "success" : "outline"} className="text-xs">
              {!egress ? "UNKNOWN" : egress.httpProxyConfigured ? "YES" : "NO"}
            </Badge>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-dark-600">Proxy agent active</span>
            <Badge variant={egress?.proxyActive ? "success" : "outline"} className="text-xs">
              {!egress ? "UNKNOWN" : egress.proxyActive ? "YES" : "NO"}
            </Badge>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-dark-600">proxy-chain honesty</span>
            <Badge
              variant={
                egress?.proxyChainConfigured
                  ? "success"
                  : egress?.proxyChainSelected || mode === "proxy-chain"
                    ? "warning"
                    : "outline"
              }
              className="text-xs max-w-[11rem] truncate"
              title={egress?.proxyChainHonesty || ""}
            >
              {egress?.proxyChainConfigured
                ? "CONFIGURED"
                : egress?.proxyChainSelected || mode === "proxy-chain"
                  ? "NOT CFG"
                  : "off"}
            </Badge>
          </div>
          {egress?.proxyChainHonesty && (
            <div className="text-[10px] text-dark-500 break-words">{egress.proxyChainHonesty}</div>
          )}
          <div className="flex items-center justify-between text-xs">
            <span className="text-dark-600">Tor TCP</span>
            <Badge variant={!egress ? "outline" : egress.torReachable ? "success" : "warning"} className="text-xs">
              {!egress ? "UNKNOWN" : egress.torReachable ? "REACHABLE" : "UNREACHABLE"}
            </Badge>
          </div>
          {egress?.torSocks && (
            <div className="text-[10px] font-mono text-dark-500 break-all">SOCKS {egress.torSocks}</div>
          )}
          {egress?.torDetail && !egress.torReachable && (
            <div className="text-[10px] font-mono text-dark-500 break-all">{egress.torDetail.slice(0, 120)}</div>
          )}
          {egress?.note && <div className="text-[10px] text-dark-600">{egress.note}</div>}
          {loadError && <div className="text-[10px] text-red-400">{loadError}</div>}
          {privacy?.checkedAt && (
            <div className="text-[10px] text-dark-500">
              checked {formatTimestamp(privacy.checkedAt, { format: "datetime" })}
            </div>
          )}
        </div>

        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm">
          <button
            onClick={() => toggleSection("status")}
            className="w-full flex items-center justify-between p-2 text-left"
          >
            <div className="flex items-center space-x-2">
              <Shield className="w-3 h-3 text-dark-700" />
              <span className="font-mono text-xs uppercase tracking-wider text-dark-800">Relay Status</span>
              <Badge variant="outline" className="text-[9px]">
                TRUTH-ONLY · NO LATENCY
              </Badge>
            </div>
            {expandedSections.status ? (
              <ChevronDown className="w-3 h-3 text-dark-600" />
            ) : (
              <ChevronRight className="w-3 h-3 text-dark-600" />
            )}
          </button>

          {expandedSections.status && (
            <div className="p-2 pt-0 space-y-2">
              {tiles.map((tile) => (
                <div key={tile.name} className="text-xs" data-relay-tile={tile.name}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <TruthDot status={tile.status} />
                      <span className="text-dark-800">{tile.name}</span>
                    </div>
                    <span className="font-mono text-[10px] text-dark-600">
                      {tile.status}
                      {tile.uiOnly ? " · UI ONLY" : ""}
                    </span>
                  </div>
                  <div className="pl-4 text-[9px] text-dark-500 break-words" title={tile.source}>
                    {tile.detail} · src: {tile.source}
                  </div>
                </div>
              ))}
              <div className="text-[10px] text-dark-500 pt-1">
                No country / latency numbers are shown — none are measured. Frame sync:{" "}
                {metadata.syncState.toUpperCase()}
              </div>
            </div>
          )}
        </div>

        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm">
          <button
            onClick={() => toggleSection("diagnostics")}
            className="w-full flex items-center justify-between p-2 text-left"
          >
            <div className="flex items-center space-x-2">
              <Zap className="w-3 h-3 text-dark-700" />
              <span className="font-mono text-xs uppercase tracking-wider text-dark-800">Diagnostics</span>
            </div>
            {expandedSections.diagnostics ? (
              <ChevronDown className="w-3 h-3 text-dark-600" />
            ) : (
              <ChevronRight className="w-3 h-3 text-dark-600" />
            )}
          </button>

          {expandedSections.diagnostics && (
            <div className="p-2 pt-0 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-dark-600">Analytics</span>
                <Badge variant={privacy?.telemetry?.analytics ? "success" : "outline"} className="text-xs">
                  {privacy?.telemetry?.analytics || "UNKNOWN"}
                </Badge>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-dark-600">Body logging</span>
                <Badge variant={privacy?.telemetry?.bodyLogging ? "success" : "outline"} className="text-xs">
                  {privacy?.telemetry?.bodyLogging || "UNKNOWN"}
                </Badge>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-dark-600">Local encryption</span>
                <Badge variant={!privacy?.encryption ? "outline" : privacy.encryption.available ? "success" : "warning"} className="text-xs">
                  {!privacy?.encryption ? "UNKNOWN" : privacy.encryption.available ? "AVAILABLE" : "UNAVAILABLE"}
                </Badge>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-dark-600">Key fingerprint</span>
                <Badge variant="outline" className="text-xs font-mono">
                  {privacy?.encryption?.keyFingerprint || "—"}
                </Badge>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-dark-600">Overall mode</span>
                <Badge variant="outline" className="text-xs font-mono uppercase">
                  {egress ? mode : "UNKNOWN"}
                </Badge>
              </div>
            </div>
          )}
        </div>

        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm">
          <button
            onClick={() => toggleSection("config")}
            className="w-full flex items-center justify-between p-2 text-left"
          >
            <div className="flex items-center space-x-2">
              <Settings className="w-3 h-3 text-dark-700" />
              <span className="font-mono text-xs uppercase tracking-wider text-dark-800">Config</span>
            </div>
            {expandedSections.config ? (
              <ChevronDown className="w-3 h-3 text-dark-600" />
            ) : (
              <ChevronRight className="w-3 h-3 text-dark-600" />
            )}
          </button>

          {expandedSections.config && (
            <div className="p-2 pt-0 space-y-2 text-[10px] font-mono text-dark-600">
              <div>S3V3N_EGRESS_MODE = {egress ? mode : "UNKNOWN"}</div>
              <div>S3V3N_HTTP_PROXY = {!egress ? "UNKNOWN" : egress.httpProxyConfigured ? "set" : "unset"}</div>
              <div>S3V3N_TOR_SOCKS = {egress?.torSocks || "default"}</div>
              <div className="text-dark-500 pt-1">
                Set egress on host (WireGuard / Tor / proxy). App honors mode — no secrets in UI.
              </div>
            </div>
          )}
        </div>

        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm">
          <button
            onClick={() => toggleSection("threats")}
            className="w-full flex items-center justify-between p-2 text-left"
          >
            <div className="flex items-center space-x-2">
              <Eye className="w-3 h-3 text-dark-700" />
              <span className="font-mono text-xs uppercase tracking-wider text-dark-800">Threat Feed</span>
              <Badge variant="outline" className="text-[9px]">
                NOT CONFIGURED · UI ONLY
              </Badge>
            </div>
            {expandedSections.threats ? (
              <ChevronDown className="w-3 h-3 text-dark-600" />
            ) : (
              <ChevronRight className="w-3 h-3 text-dark-600" />
            )}
          </button>

          {expandedSections.threats && (
            <div className="p-2 pt-0 space-y-2">
              <div className="text-[10px] text-dark-500">
                NOT CONFIGURED — no threat feed is connected to ShadowRelay, so no counts are shown. Use Hive /
                Assistant seats for Operator-owned retrieval.
              </div>
            </div>
          )}
        </div>

        <div className="cyber-panel bg-dark-200/20 border border-dark-300/30 rounded-sm">
          <button
            onClick={() => toggleSection("profiles")}
            className="w-full flex items-center justify-between p-2 text-left"
          >
            <div className="flex items-center space-x-2">
              <Globe className="w-3 h-3 text-dark-700" />
              <span className="font-mono text-xs uppercase tracking-wider text-dark-800">Profiles</span>
            </div>
            {expandedSections.profiles ? (
              <ChevronDown className="w-3 h-3 text-dark-600" />
            ) : (
              <ChevronRight className="w-3 h-3 text-dark-600" />
            )}
          </button>

          {expandedSections.profiles && (
            <div className="p-2 pt-0 space-y-2">
              <TechButton variant="outline" size="sm" className="w-full text-xs" disabled>
                Secure Comms (docs)
              </TechButton>
              <TechButton variant="outline" size="sm" className="w-full text-xs" disabled>
                Stealth Mode (docs)
              </TechButton>
              <TechButton variant="outline" size="sm" className="w-full text-xs" disabled>
                Speed Optimized (docs)
              </TechButton>
              <div className="text-[10px] text-dark-500">
                Profiles are labels — live egress is driven by host env, not these buttons.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
