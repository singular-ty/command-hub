"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

interface GlitchTextProps {
  text: string
  className?: string
  intensity?: "low" | "medium" | "high"
  continuous?: boolean
}

const glitchChars = "!@#$%^&*()_+-=[]{}|;:,.<>?/~`"

export function GlitchText({ 
  text, 
  className, 
  intensity = "low",
  continuous = false 
}: GlitchTextProps) {
  const [displayText, setDisplayText] = useState(text)
  const [isGlitching, setIsGlitching] = useState(false)

  const glitchProbability = {
    low: 0.02,
    medium: 0.05,
    high: 0.1,
  }

  useEffect(() => {
    if (!continuous) return

    const interval = setInterval(() => {
      if (Math.random() < 0.3) {
        setIsGlitching(true)
        const glitched = text
          .split("")
          .map((char) => {
            if (char === " ") return char
            if (Math.random() < glitchProbability[intensity]) {
              return glitchChars[Math.floor(Math.random() * glitchChars.length)]
            }
            return char
          })
          .join("")
        setDisplayText(glitched)
        
        setTimeout(() => {
          setDisplayText(text)
          setIsGlitching(false)
        }, 100)
      }
    }, 2000)

    return () => clearInterval(interval)
  }, [text, intensity, continuous])

  return (
    <span 
      className={cn(
        "font-mono transition-all",
        isGlitching && "glitch",
        className
      )}
    >
      {displayText}
    </span>
  )
}
