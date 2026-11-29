import { cn } from "@/lib/utils"
import type { DocStatus } from "@/lib/docs/types"

const CLASS: Record<DocStatus, string> = {
  RUNNABLE: "docs-badge docs-badge-runnable",
  PARTIAL: "docs-badge docs-badge-partial",
  PLANNED: "docs-badge docs-badge-planned",
  "IN PROGRESS": "docs-badge docs-badge-progress",
}

export function StatusBadge({ status, className }: { status: DocStatus; className?: string }) {
  return (
    <span className={cn(CLASS[status], className)}>
      {status}
    </span>
  )
}
