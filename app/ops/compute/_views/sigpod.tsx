"use client"

/**
 * /sigpod — SigPod compute console.
 * Shows measured fabric state only: probed or configured nodes, present vs
 * not-installed models, route log, job history, artifact provenance, and
 * the RunPod adapter status (not_configured when no endpoint is set).
 * Built for Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 */

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Activity, AlertTriangle, Cpu, Plus, RefreshCw, Server } from "lucide-react"
import { Sidebar } from "@/components/layout/sidebar"
import { Header } from "@/components/layout/header"
import type { ArtifactRecord, FabricJob, FabricNode, FabricSnapshot, ModelRecord, RouteDecision } from "@/lib/compute-fabric/types"

const fmtBytes = (n: number | null | undefined) => {
  if (n == null) return "—"
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}
const fmtTime = (ms: number | null | undefined) => (ms == null ? "—" : new Date(ms).toLocaleString())

function reachClass(r: string) {
  if (r === "probed") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
  if (r === "retired") return "border-zinc-600/40 bg-zinc-800/60 text-zinc-400"
  if (r === "configured_not_reachable" || r === "offline") return "border-amber-500/40 bg-amber-500/10 text-amber-300"
  return "border-zinc-500/40 bg-zinc-500/10 text-zinc-300"
}

function Badge({ children, kind }: { children: React.ReactNode; kind?: string }) {
  return (
    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wide ${reachClass(kind || "")}`}>
      {children}
    </span>
  )
}

export default function SigPodPage() {
  const [snap, setSnap] = useState<FabricSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nodeForm, setNodeForm] = useState({ id: "", baseUrl: "", label: "", runtime: "ollama", role: "field" })
  const [formMsg, setFormMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch("/api/sigpod", { cache: "no-store" })
      const data = (await r.json()) as FabricSnapshot & { error?: string }
      if (!r.ok || data.ok === false) throw new Error(data.error || `http ${r.status}`)
      setSnap(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function addNode(e: React.FormEvent) {
    e.preventDefault()
    setFormMsg(null)
    const r = await fetch("/api/sigpod", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add_node", ...nodeForm }),
    })
    const data = await r.json()
    if (!r.ok || data.ok === false) {
      setFormMsg(data.error || `http ${r.status}`)
      return
    }
    setFormMsg(`Added ${data.added?.id || nodeForm.id}`)
    setNodeForm({ id: "", baseUrl: "", label: "", runtime: "ollama", role: "field" })
    setSnap(data)
  }

  const nodes = snap?.nodes ?? []
  const models = snap?.models ?? []
  const present = models.filter((m: ModelRecord) => m.presence === "present")
  const missing = models.filter((m: ModelRecord) => m.presence === "not_installed")

  return (
    <div className="hub-shell flex bg-black text-[color:var(--ghost-ink)]">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="SigPod / Compute Fabric" />
        <main className="mx-auto max-w-6xl space-y-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-zinc-500">
                <Server className="h-3.5 w-3.5" /> SigPod
              </div>
              <h1 className="mt-1 text-2xl font-semibold text-zinc-100">Compute fabric console</h1>
              <p className="mt-2 max-w-3xl text-sm text-zinc-400">
                Local-first AI fabric. This host, plus any endpoint you attach later (a phone Termux Ollama, a single
                RunPod URL). NEX, memory, policy, and this operator surface stay local even if every remote GPU
                disappears. Values below are measured or explicitly configured — never invented as online.
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void load()} className="ghost-btn inline-flex items-center gap-1.5" disabled={busy}>
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh
              </button>
              <Link href="/ops/compute?tab=pool" className="ghost-btn inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" /> /compute pool
              </Link>
              <Link href="/ops/compute?tab=jobs" className="ghost-btn inline-flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5" /> job Frame
              </Link>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              <AlertTriangle className="h-4 w-4" /> {error}
            </div>
          )}

          <section className="grid gap-3 sm:grid-cols-4">
            <Stat label="Active nodes" value={String(nodes.length)} hint="probed or configured" />
            <Stat label="Present models" value={String(present.length)} />
            <Stat label="RunPod" value={snap?.runpod.status ?? "—"} hint={snap?.runpod.configured ? snap.runpod.endpointEnv ?? "" : "not configured"} />
            <Stat label="Jobs recorded" value={String(snap?.jobs.length ?? 0)} hint={`${snap?.routes.length ?? 0} routes logged`} />
          </section>

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">Active nodes</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Live inventory only. Add a node with an id and base URL; it is probed, not assumed reachable.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[10px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="py-1 pr-3">Id</th>
                    <th className="py-1 pr-3">Role</th>
                    <th className="py-1 pr-3">Reachability</th>
                    <th className="py-1 pr-3">CPU / RAM / GPU</th>
                    <th className="py-1">Runtimes</th>
                  </tr>
                </thead>
                <tbody>
                  {nodes.map((n: FabricNode) => (
                    <tr key={n.id} className="border-t border-[color:var(--ghost-line)] align-top">
                      <td className="py-2 pr-3 font-mono text-zinc-100">
                        {n.label}
                        <div className="text-[10px] text-zinc-500">{n.id}</div>
                      </td>
                      <td className="py-2 pr-3 text-zinc-300">{n.role}</td>
                      <td className="py-2 pr-3">
                        <Badge kind={n.reachability}>{n.reachability.replace(/_/g, " ")}</Badge>
                        <div className="mt-1 text-[10px] text-zinc-500">{n.reachabilityNote}</div>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-zinc-300">
                        <div>CPU: {n.capability?.cpu.modelName ?? "—"} {n.capability?.cpu.logicalCpus != null ? `(${n.capability.cpu.logicalCpus} logical)` : ""}</div>
                        <div>RAM: {fmtBytes(n.capability?.ram.memTotalBytes ?? null)}</div>
                        <div>
                          GPU:{" "}
                          {n.capability?.gpu.present
                            ? n.capability.gpu.devices.map((d) => `${d.name}${d.memoryTotalMiB ? ` ${d.memoryTotalMiB} MiB` : ""}`).join(", ")
                            : n.capability?.gpu.error || "not present / not probed"}
                        </div>
                      </td>
                      <td className="py-2 font-mono text-xs text-zinc-300">
                        {(n.capability?.runtimes ?? []).length === 0 && "—"}
                        {(n.capability?.runtimes ?? []).map((rt) => (
                          <div key={rt.runtime + rt.baseUrl}>
                            {rt.runtime} @ {rt.baseUrl} — {rt.reachable ? `reachable (${rt.models.join(", ") || "no tags"})` : `unreachable (${rt.error})`}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {nodes.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-3 text-zinc-500">
                        No snapshot yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <form onSubmit={addNode} className="mt-4 grid gap-2 rounded border border-dashed border-[color:var(--ghost-line)] p-3 sm:grid-cols-6">
              <div className="sm:col-span-6 flex items-center gap-2 text-xs uppercase tracking-wider text-zinc-500">
                <Plus className="h-3.5 w-3.5" /> Add a node (persisted to the fabric nodes file)
              </div>
              <input className="ghost-input sm:col-span-1" placeholder="id" value={nodeForm.id} onChange={(e) => setNodeForm({ ...nodeForm, id: e.target.value })} required />
              <input className="ghost-input sm:col-span-2" placeholder="baseUrl (http://…)" value={nodeForm.baseUrl} onChange={(e) => setNodeForm({ ...nodeForm, baseUrl: e.target.value })} required />
              <input className="ghost-input sm:col-span-1" placeholder="label" value={nodeForm.label} onChange={(e) => setNodeForm({ ...nodeForm, label: e.target.value })} />
              <select className="ghost-input sm:col-span-1" value={nodeForm.runtime} onChange={(e) => setNodeForm({ ...nodeForm, runtime: e.target.value })}>
                <option value="ollama">ollama</option>
                <option value="lmstudio">lmstudio</option>
                <option value="llamacpp">llamacpp</option>
                <option value="vllm">vllm</option>
              </select>
              <select className="ghost-input sm:col-span-1" value={nodeForm.role} onChange={(e) => setNodeForm({ ...nodeForm, role: e.target.value })}>
                <option value="field">field</option>
                <option value="attachable_gpu">attachable_gpu</option>
                <option value="mobile_dev">mobile_dev</option>
                <option value="primary_gpu">primary_gpu</option>
                <option value="relay">relay</option>
              </select>
              <div className="sm:col-span-6 flex items-center gap-3">
                <button type="submit" className="ghost-btn">Save &amp; probe</button>
                {formMsg && <span className="text-xs text-zinc-400">{formMsg}</span>}
                {snap?.nodeConfigPath && <span className="text-[10px] text-zinc-600">file: {snap.nodeConfigPath}</span>}
              </div>
            </form>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">Present models</h2>
              {present.length === 0 && <p className="mt-2 text-xs text-zinc-500">None observed on a reachable runtime.</p>}
              <ul className="mt-2 space-y-1 font-mono text-xs text-zinc-300">
                {present.map((m: ModelRecord) => (
                  <li key={m.id}>
                    {m.name} <span className="text-zinc-500">· {m.runtime} · {m.nodeId} · {m.capabilities.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">Declared roster (not installed)</h2>
              <p className="mt-1 text-xs text-zinc-500">Historical adapter profiles from the recovered design. Not assumed present.</p>
              <ul className="mt-2 space-y-1 font-mono text-xs text-zinc-400">
                {missing.map((m: ModelRecord) => (
                  <li key={m.id}>
                    {m.name} <span className="text-zinc-600">· {m.capabilities.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">RunPod adapter</h2>
            <p className="mt-2 text-sm text-zinc-300">
              Status: <Badge kind={snap?.runpod.configured ? "probed" : "configured_not_reachable"}>{snap?.runpod.status ?? "—"}</Badge>
            </p>
            <p className="mt-2 text-xs text-zinc-500">{snap?.runpod.note}</p>
            <p className="mt-1 font-mono text-[10px] text-zinc-600">
              endpoint env: {snap?.runpod.endpointEnv ?? "unset"} · key present: {snap?.runpod.apiKeyPresent ? "yes" : "no"} · url: {snap?.runpod.baseUrl ?? "—"}
            </p>
          </section>

          <History title="Route log" rows={(snap?.routes ?? []).slice().reverse()} render={(r: RouteDecision) => (
            <div className="grid gap-1 sm:grid-cols-4 font-mono text-xs">
              <div>{fmtTime(r.at)}</div>
              <div><Badge kind={r.outcome === "routed_local" ? "probed" : r.outcome === "routed_remote" ? "configured_not_reachable" : "retired"}>{r.outcome.replace(/_/g, " ")}</Badge></div>
              <div className="text-zinc-300">{r.chosenTarget ? `${r.chosenTarget.runtime} · ${r.chosenTarget.model ?? "no model"} @ ${r.chosenTarget.nodeId}` : "no target"}</div>
              <div className="text-zinc-500">{r.reason}</div>
            </div>
          )} empty="No routes recorded yet." />

          <History title="Job history" rows={(snap?.jobs ?? []).slice().reverse()} render={(j: FabricJob) => (
            <div className="grid gap-1 sm:grid-cols-4 font-mono text-xs">
              <div>{j.id}</div>
              <div><Badge kind={j.status === "complete" ? "probed" : j.status === "failed" ? "configured_not_reachable" : ""}>{j.status}</Badge> · {j.privacy}</div>
              <div className="text-zinc-300">{j.route?.chosenTarget?.model ?? j.modelPreference ?? "—"}</div>
              <div className="text-zinc-500">{j.error || j.route?.reason || j.type}</div>
            </div>
          )} empty="No jobs recorded yet." />

          <History title="Artifact provenance" rows={(snap?.artifacts ?? []).slice().reverse()} render={(a: ArtifactRecord) => (
            <div className="grid gap-1 sm:grid-cols-4 font-mono text-xs">
              <div>{a.label || a.id}</div>
              <div className="text-zinc-300">{a.sourceNodeId} · {a.model ?? "no model"}</div>
              <div className="text-zinc-500">{fmtTime(a.createdAt)} · {fmtBytes(a.size)}</div>
              <div className="truncate text-zinc-500" title={a.sha256}>sha256:{a.sha256}</div>
            </div>
          )} empty="No artifacts stored yet." />

          <section className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">Retired — historical, from the recovery document</h2>
            <p className="mt-1 text-xs text-zinc-500">
              These machines (EchoNexus_Prime_42 / RTX 4070, P16, P14s, Pixels, EchoComm Pi, T7, and related rigs) are no
              longer in service. They are not part of the active registry and are not treated as reachable.
            </p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(snap?.retiredNodes ?? []).map((n: FabricNode) => (
                <li key={n.id} className="rounded border border-zinc-800 px-3 py-2 text-xs text-zinc-500">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-zinc-400">{n.id}</span>
                    <Badge kind="retired">retired</Badge>
                  </div>
                  <div className="mt-1">{n.declaredHardware.machine}{n.declaredHardware.gpu ? ` · ${n.declaredHardware.gpu}` : ""}</div>
                </li>
              ))}
            </ul>
          </section>

          <p className="flex items-center gap-2 text-[10px] text-zinc-600">
            <Activity className="h-3 w-3" />
            Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. HOLD_VYRNA_UNSYNC · lattice_sync: false
          </p>
        </main>
      </div>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded border border-[color:var(--ghost-line)] bg-black/50 p-3">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 font-mono text-lg text-zinc-100">{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-500">{hint}</div>}
    </div>
  )
}

function History<T extends { id?: string } | object>({
  title,
  rows,
  render,
  empty,
}: {
  title: string
  rows: T[]
  render: (row: T) => React.ReactNode
  empty: string
}) {
  return (
    <section className="rounded border border-[color:var(--ghost-line)] bg-black/40 p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">{title}</h2>
      {rows.length === 0 && <p className="mt-2 text-xs text-zinc-500">{empty}</p>}
      <ul className="mt-2 space-y-2">
        {rows.map((row, i) => (
          <li key={("id" in row && typeof (row as { id?: string }).id === "string" ? (row as { id: string }).id : i) + title} className="border-t border-[color:var(--ghost-line)] pt-2">
            {render(row)}
          </li>
        ))}
      </ul>
    </section>
  )
}
