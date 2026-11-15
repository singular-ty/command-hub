"use client"

/**
 * /signalframe/compute — SignalFrame compute/job Frame (live).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import { ComputeJobFrame } from "@/components/signalframe/compute-job-frame"

export default function SignalFrameComputePage() {
  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="SignalFrame / Compute Job" />
        <main className="mx-auto max-w-4xl space-y-6 p-6">
          <ComputeJobFrame />
        </main>
      </div>
    </div>
  )
}
