"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

interface TimestampFooterProps {
  className?: string
  showLive?: boolean
}

export function TimestampFooter({ className, showLive = true }: TimestampFooterProps) {
  const [timestamp, setTimestamp] = useState<string>("")

  useEffect(() => {
    const updateTimestamp = () => {
      const now = new Date()
      const formatted = now.toISOString().replace("T", " ").slice(0, 19) + " UTC"
      setTimestamp(formatted)
    }

    updateTimestamp()

    if (showLive) {
      const interval = setInterval(updateTimestamp, 1000)
      return () => clearInterval(interval)
    }
  }, [showLive])

  return (
    <div
      className={cn(
        "w-full py-2 text-center border-t border-foreground/20",
        "font-mono text-xs tracking-wider text-foreground/40",
        className
      )}
    >
      <span className="mr-4">TIMESTAMP:</span>
      <span>{timestamp}</span>
    </div>
  )
}
