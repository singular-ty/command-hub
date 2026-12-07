"use client"

import type React from "react"
import { useState, useEffect } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { IA_SECTIONS } from "@/lib/aurora/ia"
import {
  PenTool,
  Waves,
  Terminal,
  Activity,
  Database,
  Settings,
  FileText,
  Zap,
  Brain,
  Radio,
  Satellite,
  Search,
  Network,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Home,
  TestTube,
  Wrench,
  Map,
  Camera,
  Users,
  User,
  MessageSquare,
  Radar,
  Cpu,
  HardDrive,
  BarChart3,
  Layers,
  Crosshair,
  Flame,
  ShieldCheck,
  ShieldAlert,
  Key,
  Globe,
  Monitor,
  FolderOpen,
  Smartphone,
  Shield,
  Archive,
  FolderTree,
  BookOpen,
  MessageCircle,
  Package,
  Bug,
  Sparkles,
  Eye,
  AudioLines,
  Music2,
  Mic,
  Hand,
  Menu,
  X,
  PhoneCall,
  Server,
} from "lucide-react"
import { NetworkIntelligencePanel } from "@/components/system/network-intelligence-panel"
import { SystemControlPanel } from "@/components/system/system-control-panel"

interface NavItem {
  title: string
  href?: string
  icon: React.ComponentType<{ size?: number; className?: string }>
  children?: NavItem[]
  badge?: string
  status?: "active" | "beta" | "new" | "critical"
}

// AURORA BLACK: navigation comes from the IA (lib/aurora/ia.ts); sections hold their modules, merged pages use tabs.
const SECTION_ICONS: Record<string, NavItem["icon"]> = { Home, Brain, Waves, ShieldCheck, Satellite, Crosshair, Terminal, Database, Key, Settings }

const navigationItems: NavItem[] = IA_SECTIONS.map((s) => ({
  title: s.title,
  icon: SECTION_ICONS[s.icon] ?? Layers,
  children: s.links.filter((l) => l.primary).map((l) => ({ title: l.title, href: l.href, icon: SECTION_ICONS[s.icon] ?? Layers })),
}))

const ALL_NAV_HREFS: string[] = navigationItems.flatMap((s) => (s.children ?? []).map((c) => c.href!).filter(Boolean))

function sectionsFor(pathname: string): string[] {
  const hit = (href: string) => {
    const p = href.split(/[?#]/)[0]
    return pathname === p || (p !== "/" && pathname.startsWith(p + "/"))
  }
  return IA_SECTIONS.filter((s) => s.links.some((l) => hit(l.href))).map((s) => s.title)
}

export function Sidebar() {
  const pathname = usePathname()
  const [expandedItems, setExpandedItems] = useState<string[]>(() => sectionsFor(pathname || "/"))
  const [showNetworkPanel, setShowNetworkPanel] = useState(false)
  const [showSystemPanel, setShowSystemPanel] = useState(false)
  const [networkPanelFloating, setNetworkPanelFloating] = useState(false)
  const [systemPanelFloating, setSystemPanelFloating] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    // Close drawer on route change (mobile)
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) setMobileOpen(false)
    }
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const toggleExpanded = (title: string) => {
    setExpandedItems((prev) => (prev.includes(title) ? prev.filter((item) => item !== title) : [...prev, title]))
  }

  // Longest-prefix wins, so a section overview link (e.g. /dev) is not lit while on /dev/terminal.
  const matches = (href: string) => {
    const p = href.split(/[?#]/)[0]
    return pathname === p || (p !== "/" && pathname.startsWith(p + "/"))
  }
  const bestHref = ALL_NAV_HREFS.filter(matches).sort((a, b) => b.split(/[?#]/)[0].length - a.split(/[?#]/)[0].length)[0]
  const isActive = (href: string) => {
    if (!matches(href)) return false
    return !bestHref || bestHref.split(/[?#]/)[0] === href.split(/[?#]/)[0]
  }

  const isParentActive = (children: NavItem[]) => {
    return children.some((child) => child.href && isActive(child.href))
  }

  const renderNavItem = (item: NavItem, level = 0) => {
    const hasChildren = item.children && item.children.length > 0
    const isExpanded = expandedItems.includes(item.title)
    const itemIsActive = item.href ? isActive(item.href) : hasChildren ? isParentActive(item.children!) : false

    if (hasChildren) {
      return (
        <div key={item.title} className="relative">
          <button
            onClick={() => toggleExpanded(item.title)}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-sm transition-all duration-200 relative overflow-hidden group",
              "border border-transparent hover:border-dark-400/30",
              level === 0 ? "text-dark-700" : "text-dark-600",
              itemIsActive
                ? "bg-dark-200/10 text-dark-800 border-dark-400/50 shadow-glow-sm"
                : "hover:bg-dark-100/5 hover:text-dark-700",
              level > 0 && "ml-4",
              "ghostlight-core",
            )}
          >
            {/* Glass overlay */}
            <div
              className={cn(
                "absolute inset-0 transition-opacity duration-200",
                itemIsActive
                  ? "bg-gradient-to-r from-dark-300/10 to-transparent opacity-100"
                  : "bg-gradient-to-r from-dark-400/5 to-transparent opacity-0 group-hover:opacity-100",
              )}
            />

            {/* Wireframe corners */}
            <div
              className={cn(
                "absolute top-0 right-0 w-2 h-2 border-t border-r transition-opacity duration-200",
                itemIsActive
                  ? "border-dark-500/60 opacity-100"
                  : "border-dark-400/30 opacity-0 group-hover:opacity-100",
              )}
            />
            <div
              className={cn(
                "absolute bottom-0 left-0 w-2 h-2 border-b border-l transition-opacity duration-200",
                itemIsActive
                  ? "border-dark-500/60 opacity-100"
                  : "border-dark-400/30 opacity-0 group-hover:opacity-100",
              )}
            />

            <div className="flex items-center space-x-3 relative z-10">
              <item.icon size={16} className={itemIsActive ? "text-dark-700" : "text-dark-500"} />
              <span className="font-mono tracking-wide">{item.title}</span>
              {item.status && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-xs rounded font-mono font-bold tracking-wider",
                    item.status === "new" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
                    item.status === "beta" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
                    item.status === "active" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
                    item.status === "critical" && "bg-dark-300/20 text-accent-red-500 border border-accent-red-500/30",
                  )}
                >
                  {item.status.toUpperCase()}
                </span>
              )}
            </div>
            <div className="relative z-10">
              {isExpanded ? (
                <ChevronDown size={14} className="text-dark-500" />
              ) : (
                <ChevronRight size={14} className="text-dark-500" />
              )}
            </div>
          </button>
          {isExpanded && (
            <div className="mt-1 space-y-1 relative">
              <div className="absolute left-6 top-0 bottom-0 w-px bg-dark-400/30" />
              {item.children!.map((child) => renderNavItem(child, level + 1))}
            </div>
          )}
        </div>
      )
    }

    return (
      <Link
        key={item.title}
        href={item.href!}
        className={cn(
          "flex items-center space-x-3 px-3 py-2.5 text-sm font-medium rounded-sm transition-all duration-200 relative overflow-hidden group",
          "border border-transparent hover:border-dark-400/30",
          level === 0 ? "text-dark-700" : "text-dark-600",
          itemIsActive
            ? "bg-dark-200/10 text-dark-800 border-dark-400/50 shadow-glow-sm"
            : "hover:bg-dark-100/5 hover:text-dark-700",
          level > 0 && "ml-4",
          "heartsync-protocol",
        )}
      >
        {/* Glass overlay */}
        <div
          className={cn(
            "absolute inset-0 transition-opacity duration-200",
            itemIsActive
              ? "bg-gradient-to-r from-dark-300/10 to-transparent opacity-100"
              : "bg-gradient-to-r from-dark-400/5 to-transparent opacity-0 group-hover:opacity-100",
          )}
        />

        {/* Active indicator line */}
        {itemIsActive && <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-dark-600" />}

        {/* Wireframe corners */}
        <div
          className={cn(
            "absolute top-0 right-0 w-2 h-2 border-t border-r transition-opacity duration-200",
            itemIsActive ? "border-dark-500/60 opacity-100" : "border-dark-400/30 opacity-0 group-hover:opacity-100",
          )}
        />
        <div
          className={cn(
            "absolute bottom-0 left-0 w-2 h-2 border-b border-l transition-opacity duration-200",
            itemIsActive ? "border-dark-500/60 opacity-100" : "border-dark-400/30 opacity-0 group-hover:opacity-100",
          )}
        />

        <item.icon size={16} className={cn("relative z-10", itemIsActive ? "text-dark-700" : "text-dark-500")} />
        <span className="relative z-10 min-w-0 flex-1 font-mono tracking-wide leading-tight break-words">{item.title}</span>
        {item.status && (
          <span
            className={cn(
              "px-1.5 py-0.5 text-xs rounded font-mono font-bold tracking-wider shrink-0 relative z-10",
              item.status === "new" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
              item.status === "beta" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
              item.status === "active" && "bg-dark-300/20 text-dark-600 border border-dark-400/30",
              item.status === "critical" && "bg-dark-300/20 text-accent-red-500 border border-accent-red-500/30",
            )}
          >
            {item.status.toUpperCase()}
          </span>
        )}
        {item.badge && (
          <span className="shrink-0 bg-accent-red-500/20 text-accent-red-500 px-1.5 py-0.5 text-xs rounded font-mono font-bold border border-accent-red-500/30 relative z-10">
            {item.badge}
          </span>
        )}
      </Link>
    )
  }

  return (
    <>
      {/* Mobile menu trigger — does not steal desktop chrome */}
      <button
        type="button"
        className="md:hidden fixed top-3 left-3 z-50 h-9 w-9 inline-flex items-center justify-center rounded-sm border border-dark-400/40 bg-black/80 text-dark-600 backdrop-blur-sm"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
      >
        <Menu size={18} />
      </button>

      {/* Mobile scrim */}
      {mobileOpen && (
        <button
          type="button"
          className="md:hidden fixed inset-0 z-40 hub-scrim bg-black/60 backdrop-blur-[2px]"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={cn(
          "relative ghostlight-core shrink-0 flex flex-col",
          "w-[min(16rem,85vw)] max-w-[16rem]",
          "h-dvh max-h-dvh",
          /* Desktop: in-flow column */
          "md:relative md:translate-x-0 md:z-auto",
          /* Mobile: off-canvas overlay */
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200 ease-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        )}
      >
        {/* Glass overlay background */}
        <div className="absolute inset-0 bg-black/95 backdrop-blur-md border-r border-dark-300/30 pointer-events-none">
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-dark-50/5 to-transparent" />
          <div className="absolute inset-0 bg-grid-pattern opacity-5" />
        </div>

        {/* Content */}
        <div className="relative z-10 h-full min-h-0 flex flex-col">
          {/* Header */}
          <div className="flex items-center h-14 sm:h-16 shrink-0 px-4 border-b border-dark-300/30 relative overflow-hidden">
            {/* Glass overlay */}
            <div className="absolute inset-0 bg-gradient-to-r from-dark-300/10 to-transparent" />

            {/* Wireframe corners */}
            <div className="absolute top-0 left-0 w-3 h-3 border-t border-l border-dark-400/50" />
            <div className="absolute top-0 right-0 w-3 h-3 border-t border-r border-dark-400/50" />
            <div className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-dark-400/50" />
            <div className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-dark-400/50" />

            <button
              type="button"
              className="md:hidden absolute right-2 top-1/2 -translate-y-1/2 z-20 h-8 w-8 inline-flex items-center justify-center text-dark-500 hover:text-dark-700"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
            >
              <X size={16} />
            </button>
            <div className="flex items-center space-x-2 relative z-10 min-w-0 pr-8 md:pr-0">
              {/* Singular/ty mark — shrunk top-left (ADD-ONLY branding) */}
              <div className="w-7 h-7 rounded-sm bg-black border border-dark-400/50 flex items-center justify-center relative overflow-hidden shrink-0">
                <div className="absolute inset-0 bg-gradient-to-br from-dark-300/20 to-transparent" />
                <img
                  src="/branding/logo-mark.png"
                  alt="Singular/ty"
                  className="w-6 h-6 object-contain relative z-10"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-mono font-bold text-dark-700 tracking-widest truncate">SINGULAR/TY</div>
                <div className="text-[10px] font-mono text-dark-500 tracking-wider flex items-center gap-1.5">
                  <img
                    src="/branding/ghostlight-gargantua.png"
                    alt=""
                    className="w-3.5 h-3.5 object-contain opacity-90 shrink-0"
                    title="Ghostlight"
                  />
                  <span className="truncate">GHOSTLIGHT · GL-N0–Z77</span>
                </div>
              </div>
            </div>
          </div>

          {/* Navigation */}
          {/* GB-76: one body column; on short viewports (high zoom) the whole body scrolls so
              INTELLIGENCE / NODE STATUS never squeeze or sit over the nav list (see globals.css). */}
          <div className="hub-sidebar-body scrollbar-thin">
          <div className="hub-sidebar-nav overscroll-contain py-4 scrollbar-thin">
            <div className="px-4 mb-3 text-xs font-mono font-bold text-dark-500 uppercase tracking-widest">
              NAVIGATION
            </div>
            <nav className="space-y-1 px-2">{navigationItems.map((item) => renderNavItem(item))}</nav>
          </div>

          {/* Intelligence Panels Toggle */}
          <div className="shrink-0 px-4 pt-3 pb-2 border-t border-dark-300/30">
            <div className="px-4 mb-3 text-xs font-mono font-bold text-dark-500 uppercase tracking-widest">
              INTELLIGENCE
            </div>
            <div className="space-y-2">
              <button
                onClick={() => setShowNetworkPanel(!showNetworkPanel)}
                className={cn(
                  "w-full flex items-center space-x-3 px-3 py-2 text-sm font-medium rounded-sm transition-all duration-200 relative overflow-hidden group",
                  "border border-transparent hover:border-dark-400/30",
                  showNetworkPanel
                    ? "bg-dark-200/10 text-dark-800 border-dark-400/50 shadow-glow-sm"
                    : "hover:bg-dark-100/5 hover:text-dark-700 text-dark-600",
                )}
              >
                <Globe size={16} className={showNetworkPanel ? "text-dark-700" : "text-dark-500"} />
                <span className="font-mono tracking-wide">Network Intel</span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-xs rounded font-mono font-bold tracking-wider ml-auto",
                    "bg-dark-300/20 text-dark-600 border border-dark-400/30",
                  )}
                >
                  LIVE
                </span>
              </button>

              <button
                onClick={() => setShowSystemPanel(!showSystemPanel)}
                className={cn(
                  "w-full flex items-center space-x-3 px-3 py-2 text-sm font-medium rounded-sm transition-all duration-200 relative overflow-hidden group",
                  "border border-transparent hover:border-dark-400/30",
                  showSystemPanel
                    ? "bg-dark-200/10 text-dark-800 border-dark-400/50 shadow-glow-sm"
                    : "hover:bg-dark-100/5 hover:text-dark-700 text-dark-600",
                )}
              >
                <Monitor size={16} className={showSystemPanel ? "text-dark-700" : "text-dark-500"} />
                <span className="font-mono tracking-wide">System Control</span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-xs rounded font-mono font-bold tracking-wider ml-auto",
                    "bg-dark-300/20 text-dark-600 border border-dark-400/30",
                  )}
                >
                  DIAG
                </span>
              </button>
            </div>
          </div>

          {/* User Status Panel */}
          <div className="shrink-0 px-4 pb-4">
            <div className="relative bg-black/60 backdrop-blur-sm rounded-sm p-4 border border-dark-300/40 overflow-hidden Z77-LOCKCHAIN">
              {/* Glass overlay */}
              <div className="absolute inset-0 bg-gradient-to-br from-dark-300/10 via-transparent to-dark-400/5" />

              {/* Wireframe corners */}
              <div className="absolute top-0 left-0 w-3 h-3 border-t border-l border-dark-400/50" />
              <div className="absolute top-0 right-0 w-3 h-3 border-t border-r border-dark-400/50" />
              <div className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-dark-400/50" />
              <div className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-dark-400/50" />

              <div className="relative z-10">
                <div className="text-xs font-mono font-bold mb-2 text-dark-600 tracking-widest">NODE STATUS</div>
                <div className="flex items-center text-xs font-mono text-dark-500">
                  <div className="w-2 h-2 rounded-full bg-dark-600 mr-2 shadow-glow-sm animate-pulse-slow" />
                  <div className="tracking-wider">GHOSTNODE-7</div>
                  <div className="ml-auto text-xs font-mono tracking-wider text-dark-600">UI</div>
                </div>
                <div className="mt-3 pt-2 border-t border-dark-400/30">
                  <div className="flex justify-between text-xs font-mono text-dark-500">
                    <span className="tracking-wider">CONNECTION</span>
                    <span className="text-dark-600 tracking-wider" suppressHydrationWarning>
                      {typeof window !== "undefined" && window.location.protocol === "https:" ? "HTTPS" : "HTTP"}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs font-mono text-dark-500 mt-1">
                    <span className="tracking-wider">CLEARANCE</span>
                    <span className="text-dark-600 tracking-wider">CORE-NODE</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono text-dark-500 mt-1">
                    <span className="tracking-wider">FIELD COHERENCE</span>
                    <span className="text-dark-600 tracking-wider">NOT MEASURED</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
      </aside>

      {/* Floating Intelligence Panels */}
      {showNetworkPanel && (
        <div className={cn("fixed inset-0 pointer-events-none z-40")}>
          <div className="pointer-events-auto">
            <NetworkIntelligencePanel
              isFloating={networkPanelFloating}
              onToggleFloat={() => setNetworkPanelFloating(!networkPanelFloating)}
              className={!networkPanelFloating ? "fixed top-4 right-4 max-w-[min(24rem,calc(100vw-2rem))]" : ""}
            />
          </div>
        </div>
      )}

      {showSystemPanel && (
        <div className={cn("fixed inset-0 pointer-events-none z-40")}>
          <div className="pointer-events-auto">
            <SystemControlPanel
              isFloating={systemPanelFloating}
              onToggleFloat={() => setSystemPanelFloating(!systemPanelFloating)}
              className={!systemPanelFloating ? "fixed top-4 left-4 md:left-[calc(min(16rem,85vw)+1rem)] max-w-[min(24rem,calc(100vw-2rem))]" : ""}
            />
          </div>
        </div>
      )}
    </>
  )
}

// Default export for compatibility
export default Sidebar
