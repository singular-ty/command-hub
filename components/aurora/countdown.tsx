"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

interface CountdownProps {
  seconds: number
  onComplete?: () => void
  className?: string
  showProgress?: boolean
}

export function Countdown({ 
  seconds, 
  onComplete, 
  className,
  showProgress = true 
}: CountdownProps) {
  const [remaining, setRemaining] = useState(seconds)
  const [isUrgent, setIsUrgent] = useState(false)

  useEffect(() => {
    if (remaining <= 0) {
      onComplete?.()
      return
    }

    if (remaining <= 30) {
      setIsUrgent(true)
    }

    const interval = setInterval(() => {
      setRemaining((prev) => prev - 1)
    }, 1000)

    return () => clearInterval(interval)
  }, [remaining, onComplete])

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60)
    const remainingSecs = secs % 60
    return `${mins.toString().padStart(2, "0")}:${remainingSecs.toString().padStart(2, "0")}`
  }

  const progress = (remaining / seconds) * 100

  return (
    <div className={cn("font-mono", className)}>
      <div className={cn(
        "text-sm tracking-wider",
        isUrgent ? "text-white pulse-fade" : "text-white/70"
      )}>
        AUTO-DESTRUCT: {formatTime(remaining)}
      </div>
      {showProgress && (
        <div className="mt-2 h-px bg-white/20 w-full overflow-hidden">
          <div 
            className={cn(
              "h-full bg-white transition-all duration-1000 ease-linear",
              isUrgent && "pulse-fade"
            )}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  )
}
