"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

interface RedactedTextProps {
  text: string
  className?: string
  revealable?: boolean
}

export function RedactedText({ 
  text, 
  className,
  revealable = false 
}: RedactedTextProps) {
  const [isRevealed, setIsRevealed] = useState(false)

  const redactedText = text.replace(/[^\s]/g, "█")

  if (!revealable) {
    return (
      <span className={cn("font-mono text-white/80", className)}>
        {redactedText}
      </span>
    )
  }

  return (
    <span 
      className={cn(
        "font-mono cursor-pointer transition-all duration-300",
        isRevealed ? "text-white" : "text-white/80",
        className
      )}
      onClick={() => setIsRevealed(!isRevealed)}
      onKeyDown={(e) => e.key === "Enter" && setIsRevealed(!isRevealed)}
      role="button"
      tabIndex={0}
    >
      {isRevealed ? text : redactedText}
    </span>
  )
}
