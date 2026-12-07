import { cn } from "@/lib/utils"

type StatusType = "CLASSIFIED" | "VERIFIED" | "DESTROYED" | "PENDING" | "ACTIVE" | "EXPIRED"

interface StatusBadgeProps {
  status: StatusType
  className?: string
  pulse?: boolean
}

const statusStyles: Record<StatusType, string> = {
  CLASSIFIED: "border-white text-white",
  VERIFIED: "border-white text-white bg-white/10",
  DESTROYED: "border-white/50 text-white/50 line-through",
  PENDING: "border-white/50 text-white/50",
  ACTIVE: "border-white text-white pulse-fade",
  EXPIRED: "border-white/30 text-white/30",
}

export function StatusBadge({ status, className, pulse }: StatusBadgeProps) {
  return (
    <span 
      className={cn(
        "inline-flex items-center px-2 py-0.5 text-xs font-mono uppercase tracking-wider border",
        statusStyles[status],
        pulse && "pulse-fade",
        className
      )}
    >
      [{status}]
    </span>
  )
}
