"use client"

/**
 * Shared Command Hub module chrome.
 *
 * Every module page (Companion, EchoNexus, /docs, SignalFrame, WhisperMesh,
 * AXIOS, HEIMDALLR, Ghostlight, Phone Suite, and new modules) should wrap
 * through this shell so they inherit the GB-76 sidebar, header, hub-shell
 * layout, blackframe / porcelain tokens, and ghost-grid background automatically.
 *
 * Do not introduce a page-local palette, a second sidebar, or a chatbot theme.
 * See docs/DESIGN_SYSTEM.md.
 */
import type React from "react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { cn } from "@/lib/utils"

export type HubModuleShellProps = {
  title: string
  subtitle?: string
  actions?: React.ReactNode
  children: React.ReactNode
  /** Extra classes on the scrolling <main> (default includes ghost-grid-bg + padding). */
  mainClassName?: string
  /** Extra classes on the content wrapper above the grid vignette. */
  contentClassName?: string
}

export function HubModuleShell({
  title,
  subtitle,
  actions,
  children,
  mainClassName,
  contentClassName,
}: HubModuleShellProps) {
  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title={title} subtitle={subtitle} actions={actions} />
        <main className={cn("hub-shell-scroll ghost-grid-bg min-h-0 flex-1 overflow-auto p-4", mainClassName)}>
          <div className={cn("relative z-[1] min-h-full", contentClassName)}>{children}</div>
        </main>
      </div>
    </div>
  )
}
