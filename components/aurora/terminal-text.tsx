"use client"

import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"

interface TerminalTextProps {
  text: string
  className?: string
  speed?: number
  showCursor?: boolean
  onComplete?: () => void
}

export function TerminalText({ 
  text, 
  className, 
  speed = 50, 
  showCursor = true,
  onComplete 
}: TerminalTextProps) {
  const [displayedText, setDisplayedText] = useState("")
  const [isComplete, setIsComplete] = useState(false)

  useEffect(() => {
    setDisplayedText("")
    setIsComplete(false)
    let index = 0
    
    const interval = setInterval(() => {
      if (index < text.length) {
        setDisplayedText(text.slice(0, index + 1))
        index++
      } else {
        setIsComplete(true)
        clearInterval(interval)
        onComplete?.()
      }
    }, speed)

    return () => clearInterval(interval)
  }, [text, speed, onComplete])

  return (
    <span className={cn("font-mono", className)}>
      {displayedText}
      {showCursor && (
        <span className={cn(
          "inline-block w-2 h-4 bg-white ml-0.5 align-middle",
          isComplete ? "cursor-blink" : ""
        )}>
          &nbsp;
        </span>
      )}
    </span>
  )
}
