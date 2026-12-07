import type { ReactNode } from "react"
import type { Metadata } from "next"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "AURORA BLACK — Boot",
  robots: { index: false, follow: false, nocache: true },
}

export default function BootLayout({ children }: { children: ReactNode }) {
  return <div className="ba-root min-h-screen bg-black text-white font-mono antialiased">{children}</div>
}
