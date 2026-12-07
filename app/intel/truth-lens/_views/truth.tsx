"use client"

/**
 * /truth-lens — Truth Lens research stack in the Command Hub: hunt loop, AXIOS console, evidence grading,
 * negative space, memory, pattern board, kernel + S3v3n Method docs. Backed by scripts/truth-lens (Python).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import Link from "next/link"
import { AXIOS_COMMANDS, KERNEL_DOCS } from "@/lib/truth-lens/catalog"
import { AxiosConsole, EvidenceGrader, HuntPanel, KernelDocs, MemoryPanel, PatternBoard, StatusPanel, EngagementPanel, TokenBar, useHubApi } from "@/components/truth-lens/shared"

export default function TruthLensPage() {
  const api = useHubApi()
  return (
    <div className="container mx-auto space-y-4 py-6">
      <header className="space-y-1">
        <div className="text-[10px] uppercase tracking-widest text-emerald-500">Operator Method · AXIOS kernel</div>
        <h1 className="text-3xl font-bold text-zinc-100">Truth Lens</h1>
        <p className="max-w-3xl text-sm text-zinc-400">
          Find what isn&apos;t there. Every claim carries an evidence state, a source tier and a confidence on 0.0–1.0; absence is mapped, not treated as proof; hypotheses are tested for
          disproof before promotion. Offline by default — Live is always an explicit tick. Full AXIOS command deck at{" "}
          <Link className="text-emerald-400 underline" href="/intel/truth-lens?tab=axios">
            /axios
          </Link>
          .
        </p>
        <TokenBar api={api} />
      </header>
      <div className="grid gap-4 xl:grid-cols-2">
        <HuntPanel api={api} />
        <EvidenceGrader api={api} />
      </div>
      <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="OSINT_RECON" />
      <div className="grid gap-4 xl:grid-cols-2">
        <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="NEGATIVE_SPACE" lockCommand />
        <PatternBoard api={api} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <MemoryPanel api={api} />
        <StatusPanel api={api} />
      </div>
      <EngagementPanel api={api} />
      <KernelDocs api={api} docs={KERNEL_DOCS.filter((d) => d.id !== "kernel").map((d) => ({ id: d.id, title: d.title }))} />
    </div>
  )
}
