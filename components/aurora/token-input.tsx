"use client"

import { useRef, useState, KeyboardEvent, ClipboardEvent } from "react"
import { cn } from "@/lib/utils"

interface TokenInputProps {
  length?: number
  onComplete?: (token: string) => void
  className?: string
  disabled?: boolean
}

export function TokenInput({ 
  length = 6, 
  onComplete, 
  className,
  disabled = false 
}: TokenInputProps) {
  const [values, setValues] = useState<string[]>(Array(length).fill(""))
  const inputRefs = useRef<(HTMLInputElement | null)[]>([])

  const handleChange = (index: number, value: string) => {
    if (disabled) return
    
    const newValue = value.toUpperCase().replace(/[^A-Z0-9]/g, "")
    if (newValue.length > 1) return

    const newValues = [...values]
    newValues[index] = newValue
    setValues(newValues)

    if (newValue && index < length - 1) {
      inputRefs.current[index + 1]?.focus()
    }

    if (newValues.every((v) => v) && newValues.join("").length === length) {
      onComplete?.(newValues.join(""))
    }
  }

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return
    
    if (e.key === "Backspace" && !values[index] && index > 0) {
      inputRefs.current[index - 1]?.focus()
    }
    if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus()
    }
    if (e.key === "ArrowRight" && index < length - 1) {
      inputRefs.current[index + 1]?.focus()
    }
  }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    if (disabled) return
    
    e.preventDefault()
    const pastedData = e.clipboardData
      .getData("text")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, length)
    
    const newValues = [...values]
    for (let i = 0; i < pastedData.length; i++) {
      newValues[i] = pastedData[i]
    }
    setValues(newValues)

    if (pastedData.length === length) {
      onComplete?.(pastedData)
      inputRefs.current[length - 1]?.focus()
    } else {
      inputRefs.current[pastedData.length]?.focus()
    }
  }

  return (
    <div className={cn("flex gap-2", className)}>
      {Array.from({ length }).map((_, index) => (
        <input
          key={index}
          ref={(el) => { inputRefs.current[index] = el }}
          type="text"
          maxLength={1}
          value={values[index]}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          disabled={disabled}
          className={cn(
            "w-12 h-14 text-center text-xl font-mono uppercase",
            "bg-black border border-white/30 text-white",
            "focus:border-white focus:outline-none focus:ring-1 focus:ring-white",
            "transition-colors duration-150",
            "disabled:opacity-50 disabled:cursor-not-allowed",
            values[index] && "border-white"
          )}
          autoComplete="off"
          spellCheck={false}
        />
      ))}
    </div>
  )
}
