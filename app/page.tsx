"use client"

import { useState, useEffect } from "react"
import {
  TechCard,
  TechCardContent,
  TechCardHeader,
  TechCardTitle,
} from "@/components/ui/tech-card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import {
  Terminal,
  Shield,
  Brain,
  Activity,
  Cpu,
  HardDrive,
  Wifi,
  Eye,
  Search,
  Globe,
  Phone,
  Map,
  Zap,
  MessageSquare,
} from "lucide-react"
import Link from "next/link"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { HubTokenField } from "@/components/security/hub-token-field"
import {
  EMPTY_SYS_CARDS,
  sysCardsFromSnapshot,
  moduleRowsFromHealth,
  activityRowsFromTimeline,
  overallStatus,
  type HomeSysCards,
  type HomeModuleRow,
  type HomeActivityRow,
} from "@/lib/dashboard/home-live"

export default function HomePage() {
  // Live values only — see lib/dashboard/home-live.ts. Null renders as "—" with a reason.
  const [systemStats, setSystemStats] = useState<HomeSysCards>(EMPTY_SYS_CARDS)

  const [activeModules, setActiveModules] = useState<HomeModuleRow[]>([])
  const [modulesReason, setModulesReason] = useState<string | null>("loading /api/heimdall/health")

  const [recentActivity, setRecentActivity] = useState<HomeActivityRow[]>([])
  const [activityReason, setActivityReason] = useState<string | null>("loading /api/audit/timeline")
  const [authNeeded, setAuthNeeded] = useState(false)
  const [pollKey, setPollKey] = useState(0)

  const quickActions = [
    {
      title: "AI Ops Hub",
      description: "Providers, engines, prompt router (Beast)",
      icon: Brain,
      href: "/ai/engines",
      color: "bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20",
    },
    {
      title: "Operator Assistant",
      description: "Local vault retrieval assistant (no cloud train)",
      icon: MessageSquare,
      href: "/ai/assistant",
      color: "bg-teal-500/10 text-teal-400 border-teal-500/20",
    },
    {
      title: "Command Hub",
      description: "Access main control interface",
      icon: Terminal,
      href: "/overview?tab=command",
      color: "bg-blue-500/10 text-blue-400 border-blue-500/20",
    },
    {
      title: "Intelligence",
      description: "OSINT and reconnaissance tools",
      icon: Brain,
      href: "/intel",
      color: "bg-purple-500/10 text-purple-400 border-purple-500/20",
    },
    {
      title: "Network Security",
      description: "Monitor and analyze threats",
      icon: Shield,
      href: "/ops/security?tab=network",
      color: "bg-green-500/10 text-green-400 border-green-500/20",
    },
    {
      title: "Terminal",
      description: "Direct system access",
      icon: Terminal,
      href: "/dev/terminal?tab=terminal",
      color: "bg-orange-500/10 text-orange-400 border-orange-500/20",
    },
    {
      title: "SignalFrame",
      description: "Wireframe messaging workspace",
      icon: Activity,
      href: "/signal/frame",
      color: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
    },
    {
      title: "Evidence Explorer",
      description: "Reclaim evidence browser",
      icon: HardDrive,
      href: "/vault/evidence",
      color: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    },
    {
      title: "Phone Suite",
      description: "ADB connect, mirror, and GrapheneOS control",
      icon: Phone,
      href: "/ops/devices?tab=phone",
      color: "bg-rose-500/10 text-rose-400 border-rose-500/20",
    },
    {
      title: "Kepler Map",
      description: "Geospatial intel layers (Heimdal / MapOS)",
      icon: Map,
      href: "/intel/map?tab=kepler",
      color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    },
  ]

  const intelligenceModules = [
    { name: "OSINT Dashboard", icon: Search, href: "/intel/osint?tab=osint", status: "OPEN" },
    { name: "CCTV Viewer", icon: Eye, href: "/intel/cctv", status: "OPEN" },
    { name: "Shodan Interface", icon: Globe, href: "/intel/osint?tab=shodan", status: "OPEN" },
    { name: "Phone Suite", icon: Phone, href: "/ops/devices?tab=phone", status: "OPEN" },
    { name: "Kepler Map", icon: Map, href: "/intel/map?tab=kepler", status: "OPEN" },
    { name: "Hunter Tools", icon: Search, href: "/intel/map?tab=hunter", status: "OPEN" },
    { name: "SignalFrame", icon: Activity, href: "/signal/frame", status: "OPEN" },
    { name: "Evidence Explorer", icon: HardDrive, href: "/vault/evidence", status: "OPEN" },
  ]

  useEffect(() => {
    let cancelled = false
    const getJson = async (url: string) => {
      try {
        const r = await fetch(url, { cache: "no-store" })
        return { status: r.status, body: await r.json().catch(() => null) }
      } catch (e) {
        return { status: 0, body: { ok: false, error: e instanceof Error ? e.message : "network error" } }
      }
    }
    const pollSys = async () => {
      const { status, body } = await getJson("/api/live/sys")
      if (!cancelled) setSystemStats(sysCardsFromSnapshot(body, status))
    }
    const pollSlow = async () => {
      const [h, t] = await Promise.all([getJson("/api/heimdall/health"), getJson("/api/audit/timeline?limit=5")])
      if (cancelled) return
      setAuthNeeded(h.status === 401 || t.status === 401)
      const m = moduleRowsFromHealth(h.body, h.status)
      setActiveModules(m.rows)
      setModulesReason(m.reason)
      const a = activityRowsFromTimeline(t.body, t.status)
      setRecentActivity(a.rows)
      setActivityReason(a.reason)
    }
    void pollSys()
    void pollSlow()
    const fast = setInterval(pollSys, 5000)
    const slow = setInterval(pollSlow, 30000)
    return () => {
      cancelled = true
      clearInterval(fast)
      clearInterval(slow)
    }
  }, [pollKey])

  const fmt = (v: number | null, unit: string) => (v === null ? "—" : `${v}${unit}`)

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="SINGULARITY HUB — LAUNCH" subtitle="Unified intelligence & security operations · live probes only" />
        <main className="hub-shell-scroll bg-black grid-bg p-4 sm:p-6 space-y-6">
          {authNeeded ? (
            <HubTokenField compact onSaved={() => setPollKey((k) => k + 1)} />
          ) : null}
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-mono text-2xl sm:text-3xl font-bold uppercase tracking-widest text-foreground">
            Singularity Hub
          </h1>
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground mt-1">
            Unified Intelligence & Security Operations
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <Badge variant="outline" className="font-mono text-[10px] tracking-wider">
            {overallStatus(activeModules)}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] tracking-wider">
            USER: OPERATOR
          </Badge>
        </div>
      </div>

      {/* System Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader className="space-y-0 pb-2">
            <TechCardTitle className="text-xs text-muted-foreground">CPU Usage</TechCardTitle>
            <Cpu className="h-4 w-4 text-muted-foreground" />
          </TechCardHeader>
          <TechCardContent>
            <div className="font-mono text-2xl font-bold">{fmt(systemStats.cpuPct, "%")}</div>
            <Progress value={systemStats.cpuPct ?? 0} className="mt-2" />
            <p className="text-[10px] text-muted-foreground mt-1 font-mono">
              {systemStats.available ? systemStats.cpuBasis : systemStats.reason}
            </p>
          </TechCardContent>
        </TechCard>

        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader className="space-y-0 pb-2">
            <TechCardTitle className="text-xs text-muted-foreground">Memory</TechCardTitle>
            <HardDrive className="h-4 w-4 text-muted-foreground" />
          </TechCardHeader>
          <TechCardContent>
            <div className="font-mono text-2xl font-bold">{fmt(systemStats.memoryPct, "%")}</div>
            <Progress value={systemStats.memoryPct ?? 0} className="mt-2" />
            <p className="text-[10px] text-muted-foreground mt-1 font-mono">
              {systemStats.available ? systemStats.memoryDetail : systemStats.reason}
            </p>
          </TechCardContent>
        </TechCard>

        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader className="space-y-0 pb-2">
            <TechCardTitle className="text-xs text-muted-foreground">Network</TechCardTitle>
            <Wifi className="h-4 w-4 text-muted-foreground" />
          </TechCardHeader>
          <TechCardContent>
            <div className="font-mono text-lg font-bold">
              ↓ {fmt(systemStats.rxMbps, " Mb/s")} ↑ {fmt(systemStats.txMbps, " Mb/s")}
            </div>
            <p className="text-[10px] text-muted-foreground mt-1 font-mono">
              {systemStats.available
                ? systemStats.rxMbps === null
                  ? `${systemStats.networkDetail} · rate needs a second sample`
                  : systemStats.networkDetail
                : systemStats.reason}
            </p>
          </TechCardContent>
        </TechCard>

        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader className="space-y-0 pb-2">
            <TechCardTitle className="text-xs text-muted-foreground">Uptime</TechCardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </TechCardHeader>
          <TechCardContent>
            <div className="text-2xl font-bold font-mono">{systemStats.uptime ?? "—"}</div>
            <p className="text-xs text-muted-foreground mt-2 font-mono uppercase tracking-wider">
              {systemStats.hostname ? `host ${systemStats.hostname}` : systemStats.reason}
            </p>
          </TechCardContent>
        </TechCard>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {quickActions.map((action, index) => {
          const Icon = action.icon
          return (
            <Link key={index} href={action.href}>
              <TechCard
                cornerAccent
                className={`cursor-pointer transition-all hover:scale-[1.02] ${action.color} border`}
              >
                <TechCardHeader>
                  <TechCardTitle className="flex items-center space-x-2 text-xs">
                    <Icon className="h-4 w-4" />
                    <span>{action.title}</span>
                  </TechCardTitle>
                </TechCardHeader>
                <TechCardContent>
                  <p className="text-sm opacity-80">{action.description}</p>
                </TechCardContent>
              </TechCard>
            </Link>
          )
        })}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active Modules */}
        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader>
            <TechCardTitle className="flex items-center space-x-2 text-xs">
              <Zap className="h-4 w-4" />
              <span>Active Modules</span>
            </TechCardTitle>
          </TechCardHeader>
          <TechCardContent className="space-y-3">
            {modulesReason && <p className="text-xs text-muted-foreground font-mono">{modulesReason}</p>}
            {activeModules.map((module, index) => (
              <div key={index} className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className={`w-2 h-2 rounded-full bg-${module.color}-500`} />
                  <span className="font-mono text-sm">{module.name}</span>
                </div>
                <Badge variant="outline" className="text-xs font-mono tracking-wider" title={module.detail}>
                  {module.status}
                </Badge>
              </div>
            ))}
          </TechCardContent>
        </TechCard>

        {/* Intelligence Modules */}
        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader>
            <TechCardTitle className="flex items-center space-x-2 text-xs">
              <Brain className="h-4 w-4" />
              <span>Intelligence Modules</span>
            </TechCardTitle>
          </TechCardHeader>
          <TechCardContent className="space-y-2">
            {intelligenceModules.map((module, index) => {
              const Icon = module.icon
              return (
                <Link key={index} href={module.href}>
                  <div className="flex items-center justify-between p-2 rounded-sm hover:bg-muted/50 cursor-pointer border border-transparent hover:border-neutral-800">
                    <div className="flex items-center space-x-2">
                      <Icon className="h-4 w-4" />
                      <span className="text-sm font-mono">{module.name}</span>
                    </div>
                    <Badge variant="outline" className="text-xs font-mono tracking-wider">
                      {module.status}
                    </Badge>
                  </div>
                </Link>
              )
            })}
          </TechCardContent>
        </TechCard>

        {/* Recent Activity */}
        <TechCard cornerAccent className="border-neutral-800">
          <TechCardHeader>
            <TechCardTitle className="flex items-center space-x-2 text-xs">
              <Activity className="h-4 w-4" />
              <span>Recent Activity</span>
            </TechCardTitle>
          </TechCardHeader>
          <TechCardContent className="space-y-3">
            {activityReason && <p className="text-xs text-muted-foreground font-mono">{activityReason}</p>}
            {recentActivity.map((activity, index) => (
              <div key={index} className="flex items-start space-x-3">
                <div className="text-xs text-muted-foreground font-mono mt-1">{activity.time}</div>
                <div className="flex-1">
                  <p className="text-sm">{activity.event}</p>
                  <Badge
                    variant="outline"
                    className={`text-xs mt-1 font-mono tracking-wider ${
                      activity.type === "warning"
                        ? "border-orange-500 text-orange-400"
                        : activity.type === "success"
                          ? "border-green-500 text-green-400"
                          : "border-blue-500 text-blue-400"
                    }`}
                  >
                    {activity.type.toUpperCase()}
                  </Badge>
                </div>
              </div>
            ))}
          </TechCardContent>
        </TechCard>
      </div>

      {/* Footer */}
      <div className="text-center text-sm text-muted-foreground">
        <p className="font-mono text-xs uppercase tracking-wider">
          Singularity Hub v314 - operations workspace
        </p>
        <p className="font-mono text-xs">⟐ {overallStatus(activeModules)} (Heimdall measured probes) ⟐</p>
      </div>
        </main>
      </div>
    </div>
  )
}
