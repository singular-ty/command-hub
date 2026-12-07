"use client"

import { useEffect, useState, ReactNode } from "react"
import { cn } from "@/lib/utils"

interface SecureFrameProps {
  children: ReactNode
  className?: string
  onTabSwitch?: () => void
  destroyOnTabSwitch?: boolean
}

export function SecureFrame({ 
  children, 
  className,
  onTabSwitch,
  destroyOnTabSwitch = true 
}: SecureFrameProps) {
  const [isDestroyed, setIsDestroyed] = useState(false)
  const [isBlurred, setIsBlurred] = useState(false)

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (destroyOnTabSwitch) {
          setIsDestroyed(true)
          onTabSwitch?.()
        } else {
          setIsBlurred(true)
        }
      }
    }

    const handleBlur = () => {
      setIsBlurred(true)
    }

    const handleFocus = () => {
      if (!isDestroyed) {
        setIsBlurred(false)
      }
    }

    // Prevent right-click
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault()
    }

    // Prevent print
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault()
      }
      // Prevent screenshot shortcuts
      if (e.key === "PrintScreen") {
        e.preventDefault()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("blur", handleBlur)
    window.addEventListener("focus", handleFocus)
    document.addEventListener("contextmenu", handleContextMenu)
    document.addEventListener("keydown", handleKeyDown)

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("blur", handleBlur)
      window.removeEventListener("focus", handleFocus)
      document.removeEventListener("contextmenu", handleContextMenu)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [destroyOnTabSwitch, isDestroyed, onTabSwitch])

  if (isDestroyed) {
    return (
      <div className={cn(
        "flex flex-col items-center justify-center min-h-[400px] text-center",
        className
      )}>
        <div className="text-white/50 font-mono text-sm mb-4">
          [CONTENT DESTROYED]
        </div>
        <div className="text-white/30 font-mono text-xs">
          Session terminated due to security protocol violation
        </div>
      </div>
    )
  }

  return (
    <div 
      className={cn(
        "relative select-none",
        "secure-overlay",
        isBlurred && "blur-lg pointer-events-none",
        className
      )}
      style={{
        WebkitUserSelect: "none",
        userSelect: "none",
      }}
    >
      {children}
      {/* Anti-screenshot watermark overlay */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.02] z-40"
        style={{
          backgroundImage: `repeating-linear-gradient(
            -45deg,
            transparent,
            transparent 10px,
            white 10px,
            white 11px
          )`,
        }}
      />
    </div>
  )
}
