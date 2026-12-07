"use client"

/**
 * /axios — AXIOS // command deck (kernel §28): all 11 commands with the §29 AXIOS RECON output format,
 * negative space, contradiction scan, disconfirmation, pattern board, AXIOGLYPH glyph console, memory and the verbatim kernel.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import Link from "next/link"
import { AXIOS_COMMANDS, KERNEL_DOCS } from "@/lib/truth-lens/catalog"
import { AxiosConsole, KernelDocs, MemoryPanel, PatternBoard, SongPanel, StatusPanel, EngagementPanel, TokenBar, useHubApi } from "@/components/truth-lens/shared"

export default function AxiosPage() {
  const api = useHubApi()
  return (
    <div className="container mx-auto space-y-4 py-6">
      <header className="space-y-1">
        <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-500">:: AXIOS KERNEL ONLINE :: OPERATOR = LOCAL :: METHOD = Operator Method ::</div>
        <h1 className="text-3xl font-bold text-zinc-100">AXIOS // Eye of Truth</h1>
        <p className="max-w-3xl text-sm text-zinc-400">
          Find what isn&apos;t there. See without reaction. Cross-reference it. Try to prove yourself wrong before declaring yourself right. Never invent recall; never promote inference into
          fact. Runs over saved hunts from{" "}
          <Link className="text-emerald-400 underline" href="/intel/truth-lens?tab=truth">
            /truth-lens
          </Link>{" "}
          or live when you tick Live.
        </p>
        <TokenBar api={api} />
      </header>
      <div className="grid grid-cols-2 gap-1 md:grid-cols-4 xl:grid-cols-6">
        {AXIOS_COMMANDS.map((c) => (
          <div key={c.id} className="rounded border border-zinc-800 bg-zinc-950/60 p-2">
            <div className="font-mono text-[11px] text-emerald-400">AXIOS // {c.id}</div>
            <div className="text-[10px] text-zinc-500">{c.kernel}</div>
          </div>
        ))}
      </div>
      <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="OSINT_RECON" />
      <div className="grid gap-4 xl:grid-cols-2">
        <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="NEGATIVE_SPACE" lockCommand />
        <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="CONTRADICTION_SCAN" lockCommand />
        <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="DISCONFIRM" lockCommand />
        <PatternBoard api={api} />
        <AxiosConsole api={api} commands={AXIOS_COMMANDS} initial="GLYPH" lockCommand />
      </div>
      <SongPanel api={api} />
      <div className="grid gap-4 xl:grid-cols-2">
        <MemoryPanel api={api} />
        <StatusPanel api={api} />
      </div>
      <EngagementPanel api={api} />
      <KernelDocs api={api} docs={KERNEL_DOCS.map((d) => ({ id: d.id, title: d.title }))} />
    </div>
  )
}
