import { cn } from "@/lib/utils"

interface ClassificationHeaderProps {
  level?: "UNCLASSIFIED" | "CONFIDENTIAL" | "SECRET" | "TOP SECRET"
  className?: string
}

export function ClassificationHeader({ 
  level = "CONFIDENTIAL", 
  className 
}: ClassificationHeaderProps) {
  return (
    <div className={cn(
      "w-full py-1 text-center font-mono text-xs tracking-[0.3em] border-y border-white/30",
      className
    )}>
      <span className="text-white/70">{"//"} {level} {"//"}</span>
    </div>
  )
}
