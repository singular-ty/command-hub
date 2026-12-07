"use client"

/**
 * Hub-wide AURORA BLACK chrome: scanline overlay + live timestamp footer (from design "a").
 * Rendered once from the root layout. Hidden on the standalone portal/boot pages, which draw their own.
 */
import { usePathname } from "next/navigation"
import { ScanlineOverlay } from "./scanline-overlay"
import { TimestampFooter } from "./timestamp-footer"

export function AuroraChrome() {
  const pathname = usePathname() || "/"
  if (pathname.startsWith("/black-aurora") || pathname.startsWith("/boot")) return null
  return (
    <>
      <div className="aurora-scanlines">
        <ScanlineOverlay intensity="light" />
      </div>
      <TimestampFooter className="aurora-timestamp-footer bg-black/80" />
    </>
  )
}
