"use client"

/**
 * /intelligence/graph — Singular/ty Intel Graph (PRIMARY intel surface, proprietary, no Maltego needed).
 * Views: 3D data-web (deck.gl), Kanban board, table. Sources: Tumbleweed corpus, DB Search Suite
 * (JSON + SQL), OSINT seeds + iKy results, live transforms. Nodes merge across sources.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import dynamic from "next/dynamic"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Boxes, CalendarClock, Columns3, Download, Fingerprint, Network, Plug, RefreshCw, Share2, Table2, Trash2, Upload, Wand2 } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"
import { KanbanBoard } from "@/components/intel-graph/kanban"
import { INTEL_NODE_TYPES, KANBAN_LANES, type IntelGraph, type IntelNode, type KanbanLane } from "@/lib/intel-graph/model"

const Graph3D = dynamic(() => import("@/components/intel-graph/graph-3d").then((m) => m.Graph3D), {
  ssr: false,
  loading: () => <div className="h-[560px] rounded border border-[color:var(--ghost-line)] bg-black" />,
})

type View = "web" | "kanban" | "table" | "import" | "connectors" | "timeline" | "identities" | "maltego"
interface TransformMeta {
  id: string
  name: string
  description: string
  inputTypes: string[]
  kind: string
  cost?: string
  provider?: string
  configured?: boolean
  missing?: string[]
}
interface ConnectorInfo {
  id: string
  name: string
  cost: string
  state: string
  envKeys: string[]
  detail: string
  transforms: string[]
  signup: string
  probe: boolean
}
interface FanRow {
  transform: string
  name: string
  provider: string
  cost: string
  hop: number
  input: string
  status: string
  entities: number
  error?: string
  detail?: string
  messages?: string[]
}
interface TimelineEvent {
  ts: string
  kind: string
  title: string
  nodeId: string
  nodeLabel: string
  detail?: string
}
interface IdentityCluster {
  id: string
  label: string
  confidence: "corroborated" | "single-breach"
  members: Array<{ id: string; type: string; value: string; label: string }>
  links: Array<{ a: string; b: string; breaches: string[]; strength: string }>
  breaches: string[]
}
const TL_KINDS = ["certificate", "dns", "breach", "account", "capture", "registration", "document", "signal"] as const
interface Stats {
  nodes: number
  edges: number
  byType: Record<string, number>
  bySource: Record<string, number>
  byLane: Record<string, number>
  multiSource: number
}

export default function IntelGraphPage() {
  const [token, setToken] = useState("")
  const [view, setView] = useState<View>("web")
  const [graph, setGraph] = useState<IntelGraph>({ version: 1, nodes: [], edges: [], updatedAt: "" })
  const [stats, setStats] = useState<Stats | null>(null)
  const [err, setErr] = useState("")
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [transforms, setTransforms] = useState<TransformMeta[]>([])
  const [q, setQ] = useState("")
  const [typeF, setTypeF] = useState("")
  const [sourceF, setSourceF] = useState("")
  // import form state
  const [seed, setSeed] = useState("")
  const [twMin, setTwMin] = useState("0")
  const [docId, setDocId] = useState("")
  const [docs, setDocs] = useState<Array<{ id: string; name: string }>>([])
  const [jsonExpr, setJsonExpr] = useState("$..email")
  const [jsonType, setJsonType] = useState("auto")
  const [jsonValueKey, setJsonValueKey] = useState("")
  const [sql, setSql] = useState("SELECT email, domain FROM people")
  const [sqlCol, setSqlCol] = useState("email")
  const [sqlLink, setSqlLink] = useState("")
  const [ikyTask, setIkyTask] = useState("")
  // connector mesh
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([])
  const [probes, setProbes] = useState<Record<string, string>>({})
  const [fanSel, setFanSel] = useState("")
  const [fanKeyed, setFanKeyed] = useState(true)
  const [fanDepth, setFanDepth] = useState("2")
  const [fanRows, setFanRows] = useState<FanRow[]>([])
  // timeline + identities
  const [tlKinds, setTlKinds] = useState<string[]>([...TL_KINDS])
  const [tlFocus, setTlFocus] = useState(false)
  const [tl, setTl] = useState<{ events: TimelineEvent[]; total: number; counts: Record<string, number> } | null>(null)
  const [idMin, setIdMin] = useState("1")
  const [ids, setIds] = useState<{ clusters: IdentityCluster[]; stats: { breachNodes: number; anchoredPairs: number; ambiguousEdges: number } } | null>(null)

  const auth = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  const load = useCallback(
    async (tok?: string) => {
      setErr("")
      const h = tok !== undefined ? (tok ? { Authorization: `Bearer ${tok}` } : {}) : auth()
      try {
        const r = await fetch("/api/intel-graph", { headers: h, cache: "no-store" })
        const d = await r.json()
        if (!r.ok) {
          setErr(d.error || `HTTP ${r.status}`)
          return
        }
        setGraph(d.graph)
        setStats(d.stats)
        const t = await fetch("/api/intel-graph/transforms", { headers: h }).then((x) => x.json())
        if (Array.isArray(t.transforms)) setTransforms(t.transforms)
        const c = await fetch("/api/intel-graph/connectors", { headers: h }).then((x) => x.json()).catch(() => ({}))
        if (Array.isArray(c.connectors)) setConnectors(c.connectors)
        const j = await fetch("/api/db-search/json", { headers: h }).then((x) => x.json()).catch(() => ({}))
        if (Array.isArray(j.docs)) setDocs(j.docs)
      } catch (e) {
        setErr((e as Error).message)
      }
    },
    [auth],
  )

  useEffect(() => {
    let saved = ""
    try {
      saved = window.localStorage.getItem("hubApiToken") || ""
    } catch {
      /* ignore */
    }
    if (saved) setToken(saved)
    try {
      const v = new URLSearchParams(window.location.search).get("view")
      if (v && ["web", "kanban", "table", "import", "connectors", "timeline", "identities", "maltego"].includes(v)) setView(v as View)
    } catch {
      /* ignore */
    }
    void load(saved)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const post = useCallback(
    async (body: Record<string, unknown>, okMsg?: (d: Record<string, unknown>) => string) => {
      setBusy(true)
      setMsg("")
      try {
        const r = await fetch("/api/intel-graph", { method: "POST", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify(body) })
        const d = await r.json()
        if (!r.ok || !d.ok) setMsg(`${d.error || r.status}${d.detail ? ": " + d.detail : ""}`)
        else setMsg(okMsg ? okMsg(d) : "ok")
        await load()
        return d
      } catch (e) {
        setMsg((e as Error).message)
      } finally {
        setBusy(false)
      }
    },
    [auth, load],
  )

  const selected = useMemo(() => graph.nodes.find((n) => n.id === selectedId) || null, [graph, selectedId])
  const neighbors = useMemo(() => {
    if (!selected) return []
    return graph.edges
      .filter((e) => e.source === selected.id || e.target === selected.id)
      .map((e) => ({ e, other: graph.nodes.find((n) => n.id === (e.source === selected.id ? e.target : e.source)) }))
      .filter((x) => x.other)
  }, [graph, selected])
  const applicable = useMemo(() => (selected ? transforms.filter((t) => t.inputTypes.includes(selected.type)) : []), [transforms, selected])

  const filterFn = useCallback(
    (n: IntelNode) =>
      (!typeF || n.type === typeF) &&
      (!sourceF || n.sources.includes(sourceF as IntelNode["sources"][number])) &&
      (!q || n.label.toLowerCase().includes(q.toLowerCase()) || n.value.includes(q.toLowerCase())),
    [typeF, sourceF, q],
  )
  const filtered = useMemo(() => {
    if (!typeF && !sourceF && !q) return graph
    const keep = new Set(graph.nodes.filter(filterFn).map((n) => n.id))
    return { ...graph, nodes: graph.nodes.filter((n) => keep.has(n.id)), edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)) }
  }, [graph, filterFn, typeF, sourceF, q])

  const runFanout = async (body: Record<string, unknown>) => {
    const d = (await post(
      { action: "fanout", includeKeyed: fanKeyed, depth: Number(fanDepth), ...body },
      (r) => `fan-out: +${r.added} nodes, +${r.edges} edges across ${(r.results as FanRow[]).length} transform run(s)`,
    )) as { ok?: boolean; id?: string; results?: FanRow[] } | undefined
    if (d?.ok) {
      setFanRows(d.results || [])
      if (d.id) setSelectedId(d.id)
    }
  }
  const runTimeline = async () => {
    const r = await fetch("/api/intel-graph", { method: "POST", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify({ action: "timeline", kinds: tlKinds, ...(tlFocus && selectedId ? { focus: selectedId } : {}) }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.ok) return setMsg(`${d.error || r.status}`)
    setTl({ events: d.events, total: d.total, counts: d.counts })
  }
  const runIdentities = async (commit: boolean) => {
    const d = (await post({ action: "identities", minBreaches: Number(idMin), commit }, (r) =>
      commit ? `identity candidates written: +${(r.committed as { addedNodes: number }).addedNodes} notes` : `${(r.clusters as unknown[]).length} identity candidate(s)`,
    )) as { ok?: boolean; clusters?: IdentityCluster[]; stats?: { breachNodes: number; anchoredPairs: number; ambiguousEdges: number } } | undefined
    if (d?.ok && d.clusters && d.stats) setIds({ clusters: d.clusters, stats: d.stats })
  }
  useEffect(() => {
    if (view === "timeline" && token) void runTimeline()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])
  const probe = async (id: string) => {
    setProbes((p) => ({ ...p, [id]: "probing…" }))
    const r = await fetch("/api/intel-graph/connectors", { method: "POST", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify({ probe: id }) })
      .then((x) => x.json())
      .catch((e) => ({ probe: { ok: false, detail: (e as Error).message } }))
    setProbes((p) => ({ ...p, [id]: `${r.probe?.ok ? "✓" : "✗"} ${r.probe?.detail || r.error || ""}` }))
  }

  const moveLane = (id: string, lane: KanbanLane) => void post({ action: "set-lane", id, lane }, () => `moved to ${lane}`)

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = "singularity-intel-graph.json"
    a.click()
  }

  return (
    <SuiteShell
      title="Singular/ty Intel Graph"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/intelligence/db-search" label="DB Search" />
          <SuiteNavLink href="/offsec/iky" label="iKy" />
          <SuiteNavLink href="/offsec/osint" label="OSINT Suite" />
          <SuiteNavLink href="/intelligence/kepler/engine" label="Kepler / Tumbleweed" />
          <SuiteNavLink href="/offsec/graph" label="Scratch graph (legacy)" />
        </>
      }
    >
      <div className="space-y-3" data-testid="intel-graph-page">
        <div className="flex flex-wrap items-end gap-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-2 text-xs">
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Hub API token</label>
            <input
              type="password"
              className="ghost-input !w-56"
              placeholder="Hub API token"
              value={token}
              onChange={(e) => {
                setToken(e.target.value)
                try {
                  window.localStorage.setItem("hubApiToken", e.target.value)
                } catch {
                  /* ignore */
                }
              }}
            />
          </div>
          <button type="button" className="ghost-btn" onClick={() => void load()}>
            <RefreshCw size={12} className="mr-1 inline" />
            Refresh
          </button>
          <div className="font-mono text-[11px] text-[color:var(--ghost-dim)]" data-testid="intel-graph-stats">
            {err ? (
              <span className="text-red-300">Hub said: {err}</span>
            ) : stats ? (
              <>
                {stats.nodes} nodes · {stats.edges} edges · {stats.multiSource} cross-source ·{" "}
                {Object.entries(stats.bySource)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(" ")}
              </>
            ) : (
              "loading…"
            )}
          </div>
          <div className="ml-auto flex flex-wrap gap-1">
            {(
              [
                ["web", "3D data web", Boxes],
                ["kanban", "Kanban", Columns3],
                ["table", "Table", Table2],
                ["import", "Import", Upload],
                ["connectors", "Connectors", Plug],
                ["timeline", "Timeline", CalendarClock],
                ["identities", "Identities", Fingerprint],
                ["maltego", "Maltego interop", Network],
              ] as const
            ).map(([v, label, Icon]) => (
              <button key={v} type="button" className="ghost-btn" data-on={view === v ? "true" : undefined} onClick={() => setView(v)} data-testid={`intel-graph-tab-${v}`}>
                <Icon size={12} className="mr-1 inline" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <form
          className="flex flex-wrap items-end gap-2 rounded border border-[color:var(--ghost-line)] bg-black/40 p-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault()
            if (fanSel.trim()) void runFanout({ selector: fanSel.trim() })
          }}
          data-testid="fanout-bar"
        >
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Connector-mesh query (fans out to every connector)</label>
            <input className="ghost-input !w-72" placeholder="email / domain / IP / username / CVE-… / product version" value={fanSel} onChange={(e) => setFanSel(e.target.value)} data-testid="fanout-selector" />
          </div>
          <label className="flex items-center gap-1 text-[color:var(--ghost-dim)]" title="Keyed connectors that are configured may spend your Shodan/DeHashed/Leak-Lookup/IntelX credits">
            <input type="checkbox" checked={fanKeyed} onChange={(e) => setFanKeyed(e.target.checked)} data-testid="fanout-keyed" /> use keyed connectors
          </label>
          <select className="ghost-input !w-40" value={fanDepth} onChange={(e) => setFanDepth(e.target.value)} title="Hop 2 runs only free on-box transforms (Exploit-DB offline, Tumbleweed, DB-search)">
            <option value="1">1 hop</option>
            <option value="2">2 hops (free on-box)</option>
          </select>
          <button type="submit" className="ghost-btn" data-on="true" disabled={busy || !fanSel.trim()} data-testid="fanout-run">
            <Share2 size={12} className="mr-1 inline" />
            Fan out
          </button>
          <span className="text-[10px] text-[color:var(--ghost-faint)]">
            {connectors.length ? `${connectors.filter((c) => c.state === "ready").length}/${connectors.length} connectors ready` : ""}
          </span>
        </form>

        {fanRows.length > 0 && (
          <div className="max-h-56 overflow-auto rounded border border-[color:var(--ghost-line)] text-xs" data-testid="fanout-results">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="sticky top-0 bg-black text-[color:var(--ghost-dim)]">
                <tr>
                  <th className="p-1">hop</th>
                  <th className="p-1">transform</th>
                  <th className="p-1">provider</th>
                  <th className="p-1">input</th>
                  <th className="p-1">status</th>
                  <th className="p-1">entities / detail</th>
                </tr>
              </thead>
              <tbody>
                {fanRows.map((r, i) => (
                  <tr key={`${r.transform}-${r.input}-${i}`} className="border-t border-[color:var(--ghost-line)]" data-testid={`fanout-row-${r.transform}`} data-status={r.status}>
                    <td className="p-1">{r.hop}</td>
                    <td className="p-1">{r.name}</td>
                    <td className="p-1">
                      {r.provider} <span className="text-[9px] text-[color:var(--ghost-faint)]">{r.cost}</span>
                    </td>
                    <td className="p-1 text-[color:var(--ghost-dim)]">{r.input}</td>
                    <td className={`p-1 ${r.status === "ok" ? "text-emerald-300" : r.status === "needs_key" ? "text-amber-300" : "text-red-300"}`}>{r.status === "needs_key" ? "needs key" : r.status}</td>
                    <td className="p-1">{r.status === "ok" ? `${r.entities}${r.messages?.length ? " · " + r.messages.join("; ") : ""}` : r.detail || r.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(view === "web" || view === "kanban" || view === "table") && (
          <div className="flex flex-wrap items-end gap-2 text-xs">
            <input className="ghost-input !w-56" placeholder="filter label / value" value={q} onChange={(e) => setQ(e.target.value)} data-testid="intel-graph-filter" />
            <select className="ghost-input !w-36" value={typeF} onChange={(e) => setTypeF(e.target.value)}>
              <option value="">all types</option>
              {INTEL_NODE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t} {stats?.byType[t] ? `(${stats.byType[t]})` : ""}
                </option>
              ))}
            </select>
            <select className="ghost-input !w-40" value={sourceF} onChange={(e) => setSourceF(e.target.value)}>
              <option value="">all sources</option>
              {Object.keys(stats?.bySource || {}).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button type="button" className="ghost-btn" onClick={() => void post({ action: "crosslink" }, (d) => `cross-link added ${d.addedEdges} edges`)} disabled={busy}>
              <Wand2 size={12} className="mr-1 inline" />
              Cross-link
            </button>
            <button type="button" className="ghost-btn" onClick={exportJson} disabled={!graph.nodes.length}>
              <Download size={12} className="mr-1 inline" />
              Export JSON
            </button>
          </div>
        )}

        <div className="grid gap-3 lg:grid-cols-[1fr_22rem]">
          <div>
            {view === "web" && <Graph3D graph={filtered} selectedId={selectedId} onSelect={(n) => setSelectedId(n?.id ?? null)} />}
            {view === "kanban" && (
              <KanbanBoard graph={graph} filter={filterFn} selectedId={selectedId} onSelect={(n) => setSelectedId(n.id)} onMove={moveLane} />
            )}
            {view === "table" && (
              <div className="max-h-[600px] overflow-auto rounded border border-[color:var(--ghost-line)]" data-testid="intel-graph-table">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="sticky top-0 bg-black">
                    <tr className="text-[color:var(--ghost-dim)]">
                      <th className="p-1">type</th>
                      <th className="p-1">label</th>
                      <th className="p-1">sources</th>
                      <th className="p-1">lane</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.nodes.slice(0, 1000).map((n) => (
                      <tr key={n.id} className={`cursor-pointer border-t border-[color:var(--ghost-line)] ${selectedId === n.id ? "bg-white/10" : ""}`} onClick={() => setSelectedId(n.id)}>
                        <td className="p-1">{n.type}</td>
                        <td className="p-1">{n.label}</td>
                        <td className="p-1">{n.sources.join(", ")}</td>
                        <td className="p-1">{n.lane}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.nodes.length === 0 && <div className="p-3 text-[color:var(--ghost-dim)]">No nodes. Use Import.</div>}
              </div>
            )}
            {view === "import" && (
              <div className="grid gap-3 md:grid-cols-2" data-testid="intel-graph-import">
                <section className="ghost-glass space-y-1 p-3 text-xs">
                  <div className="ghost-label">Tumbleweed corpus (data/tumbleweed)</div>
                  <label className="text-[color:var(--ghost-dim)]">Min mentions</label>
                  <input className="ghost-input !w-24" value={twMin} onChange={(e) => setTwMin(e.target.value)} />
                  <button type="button" className="ghost-btn" data-on="true" disabled={busy} onClick={() => void post({ action: "import-tumbleweed", minMentions: Number(twMin) || 0 }, (d) => `${d.note} → +${d.addedNodes} nodes, ${d.mergedNodes} merged, +${d.addedEdges} edges`)} data-testid="import-tumbleweed">
                    Import Tumbleweed
                  </button>
                </section>
                <section className="ghost-glass space-y-1 p-3 text-xs">
                  <div className="ghost-label">OSINT seed (selector)</div>
                  <input className="ghost-input" placeholder="domain / email / username / IP" value={seed} onChange={(e) => setSeed(e.target.value)} data-testid="import-seed" />
                  <button type="button" className="ghost-btn" data-on="true" disabled={busy || !seed} onClick={() => void post({ action: "import-osint", selector: seed }, (d) => `seeded (+${d.addedNodes})`)} data-testid="import-seed-run">
                    Add seed
                  </button>
                  <div className="ghost-label mt-2">iKy result (completed task id)</div>
                  <input className="ghost-input" placeholder="iKy task uuid from /offsec/iky" value={ikyTask} onChange={(e) => setIkyTask(e.target.value)} />
                  <button type="button" className="ghost-btn" disabled={busy || !ikyTask} onClick={() => void post({ action: "import-iky", task: ikyTask }, (d) => `${d.note} → +${d.addedNodes}`)}>
                    Import iKy result
                  </button>
                </section>
                <section className="ghost-glass space-y-1 p-3 text-xs">
                  <div className="ghost-label">DB Search — JSON document</div>
                  <select className="ghost-input" value={docId} onChange={(e) => setDocId(e.target.value)} data-testid="import-json-doc">
                    <option value="">{docs.length ? "choose a document" : "no documents — upload at /intelligence/db-search"}</option>
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <input className="ghost-input" value={jsonExpr} onChange={(e) => setJsonExpr(e.target.value)} placeholder="JSONPath" />
                  <div className="flex gap-1">
                    <select className="ghost-input" value={jsonType} onChange={(e) => setJsonType(e.target.value)}>
                      <option value="auto">auto-classify</option>
                      {INTEL_NODE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input className="ghost-input" value={jsonValueKey} onChange={(e) => setJsonValueKey(e.target.value)} placeholder="valueKey (objects)" />
                  </div>
                  <button type="button" className="ghost-btn" data-on="true" disabled={busy || !docId} onClick={() => void post({ action: "import-json", docId, expression: jsonExpr, type: jsonType, valueKey: jsonValueKey || undefined }, (d) => `${d.note} → +${d.addedNodes}, ${d.mergedNodes} merged`)}>
                    Import JSON matches
                  </button>
                </section>
                <section className="ghost-glass space-y-1 p-3 text-xs">
                  <div className="ghost-label">DB Search — SQL (read-only)</div>
                  <textarea className="ghost-input min-h-[4rem] font-mono" value={sql} onChange={(e) => setSql(e.target.value)} />
                  <div className="flex gap-1">
                    <input className="ghost-input" value={sqlCol} onChange={(e) => setSqlCol(e.target.value)} placeholder="value column" />
                    <input className="ghost-input" value={sqlLink} onChange={(e) => setSqlLink(e.target.value)} placeholder="link column (optional)" />
                  </div>
                  <button type="button" className="ghost-btn" data-on="true" disabled={busy} onClick={() => void post({ action: "import-sql", sql, valueColumn: sqlCol, linkColumn: sqlLink || undefined }, (d) => `${d.note} → +${d.addedNodes}, +${d.addedEdges} edges`)}>
                    Import SQL rows
                  </button>
                  <div className="text-[10px] text-[color:var(--ghost-faint)]">Needs DB_SEARCH_DATABASE_URL or DB_SEARCH_SQLITE_PATH; otherwise the hub answers no_db_configured.</div>
                </section>
                <section className="ghost-glass space-y-1 p-3 text-xs md:col-span-2">
                  <button type="button" className="ghost-btn danger" disabled={busy || !graph.nodes.length} onClick={() => window.confirm("Clear the whole intel graph?") && void post({ action: "clear", confirm: "clear" }, () => "graph cleared")}>
                    <Trash2 size={12} className="mr-1 inline" />
                    Clear graph
                  </button>
                </section>
              </div>
            )}
            {view === "connectors" && (
              <div className="grid gap-2 md:grid-cols-2" data-testid="intel-graph-connectors">
                {connectors.map((c) => (
                  <section key={c.id} className="ghost-glass space-y-1 p-3 text-xs" data-testid={`connector-${c.id}`} data-state={c.state}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[color:var(--ghost-ink)]">{c.name}</div>
                      <span
                        className={`rounded border px-1 font-mono text-[10px] ${c.state === "ready" ? "border-emerald-500/50 text-emerald-300" : c.state === "needs-key" ? "border-amber-500/50 text-amber-300" : "border-sky-500/50 text-sky-300"}`}
                        data-testid={`connector-state-${c.id}`}
                      >
                        {c.state} · {c.cost}
                      </span>
                    </div>
                    <div className="text-[color:var(--ghost-dim)]">{c.detail}</div>
                    {c.envKeys.length > 0 && <div className="font-mono text-[10px] text-[color:var(--ghost-faint)]">env: {c.envKeys.join(", ")}</div>}
                    <div className="font-mono text-[10px] text-[color:var(--ghost-faint)]">{c.transforms.join(" · ")}</div>
                    <div className="flex items-center gap-2">
                      <a className="underline" href={c.signup} target="_blank" rel="noreferrer noopener">
                        provider
                      </a>
                      {c.probe && (
                        <button type="button" className="ghost-btn" onClick={() => void probe(c.id)} disabled={c.state !== "ready"} data-testid={`connector-probe-${c.id}`}>
                          Test key
                        </button>
                      )}
                      {probes[c.id] && <span className="font-mono text-[10px]">{probes[c.id]}</span>}
                    </div>
                  </section>
                ))}
                {connectors.length === 0 && <div className="text-[color:var(--ghost-dim)]">Enter the hub token and Refresh to load connector status.</div>}
              </div>
            )}
            {view === "timeline" && (
              <div className="ghost-glass space-y-2 p-3 text-xs" data-testid="intel-graph-timeline">
                <div className="flex flex-wrap items-center gap-1">
                  {TL_KINDS.map((k) => (
                    <label key={k} className="flex items-center gap-1 rounded border border-[color:var(--ghost-line)] px-1.5 py-0.5">
                      <input type="checkbox" checked={tlKinds.includes(k)} onChange={(e) => setTlKinds((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
                      {k} {tl?.counts[k] ? <span className="text-[color:var(--ghost-faint)]">({tl.counts[k]})</span> : null}
                    </label>
                  ))}
                  <label className="ml-2 flex items-center gap-1 text-[color:var(--ghost-dim)]">
                    <input type="checkbox" checked={tlFocus} onChange={(e) => setTlFocus(e.target.checked)} disabled={!selectedId} /> only selected node + neighbors
                  </label>
                  <button type="button" className="ghost-btn" data-on="true" onClick={() => void runTimeline()} data-testid="timeline-run">
                    Build timeline
                  </button>
                </div>
                {tl && (
                  <div className="text-[color:var(--ghost-dim)]" data-testid="timeline-total">
                    {tl.total} dated event(s) from certificates, passive DNS, breaches, accounts, media, RDAP and documents already in the graph
                  </div>
                )}
                <div className="max-h-[520px] overflow-auto">
                  <table className="w-full font-mono text-[11px]">
                    <tbody>
                      {tl?.events.map((e, i) => (
                        <tr key={`${e.nodeId}-${e.ts}-${i}`} className="cursor-pointer border-t border-[color:var(--ghost-line)] hover:bg-white/5" onClick={() => setSelectedId(e.nodeId)} data-testid="timeline-event" data-kind={e.kind}>
                          <td className="whitespace-nowrap p-1 text-[color:var(--ghost-dim)]">{e.ts.slice(0, 10)}</td>
                          <td className="p-1">
                            <span className="rounded border border-[color:var(--ghost-line)] px-1">{e.kind}</span>
                          </td>
                          <td className="p-1">{e.title}</td>
                          <td className="p-1 text-[color:var(--ghost-dim)]">{e.nodeLabel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {tl && tl.events.length === 0 && <div className="p-2 text-[color:var(--ghost-dim)]">No dated facts yet. Run certificate, passive-DNS, RDAP, breach or person-recon lookups first.</div>}
                </div>
              </div>
            )}
            {view === "identities" && (
              <div className="ghost-glass space-y-2 p-3 text-xs" data-testid="intel-graph-identities">
                <p className="text-[color:var(--ghost-dim)]">
                  Breach → identity: groups emails, usernames, names and phones that co-occur with a queried selector inside breach records already in the graph
                  (DeHashed / Leak-Lookup results). <b>corroborated</b> = the pair appears together in ≥ 2 breaches. Candidates are leads, not identifications. No network calls.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select className="ghost-input !w-48" value={idMin} onChange={(e) => setIdMin(e.target.value)}>
                    <option value="1">≥ 1 shared breach</option>
                    <option value="2">≥ 2 shared breaches</option>
                  </select>
                  <button type="button" className="ghost-btn" data-on="true" disabled={busy} onClick={() => void runIdentities(false)} data-testid="identities-run">
                    Correlate
                  </button>
                  <button type="button" className="ghost-btn" disabled={busy || !ids?.clusters.length} onClick={() => void runIdentities(true)} data-testid="identities-commit">
                    Write candidates to graph
                  </button>
                </div>
                {ids && (
                  <div className="font-mono text-[10px] text-[color:var(--ghost-dim)]" data-testid="identities-stats">
                    {ids.clusters.length} candidate(s) · {ids.stats.breachNodes} breach node(s) with anchors · {ids.stats.anchoredPairs} pair(s) · {ids.stats.ambiguousEdges} unattributable edge(s) skipped
                  </div>
                )}
                <div className="grid gap-2 md:grid-cols-2">
                  {ids?.clusters.map((c) => (
                    <section key={c.id} className="rounded border border-[color:var(--ghost-line)] p-2" data-testid="identity-cluster" data-confidence={c.confidence}>
                      <div className="flex justify-between gap-2">
                        <b className="break-all">{c.label}</b>
                        <span className={c.confidence === "corroborated" ? "text-emerald-300" : "text-amber-300"}>{c.confidence}</span>
                      </div>
                      <ul className="mt-1 space-y-0.5">
                        {c.members.map((m) => (
                          <li key={m.id}>
                            <button type="button" className="underline" onClick={() => setSelectedId(m.id)}>
                              {m.type}: {m.value}
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-1 text-[10px] text-[color:var(--ghost-dim)]">breaches: {c.breaches.join(", ")}</div>
                    </section>
                  ))}
                </div>
              </div>
            )}
            {view === "maltego" && (
              <div className="ghost-glass space-y-2 p-3 text-xs" data-testid="intel-graph-maltego">
                <p>
                  <strong>The native Singular/ty graph needs no Maltego.</strong> For operators who already own Maltego Desktop (a Maltego Technologies product that
                  requires its own license), the hub exposes the same transforms over the Maltego TRX protocol.
                </p>
                <pre className="overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/80 p-2 font-mono text-[11px]">
{`TRX endpoint:  POST /api/intel-graph/trx/<transformId>   (MaltegoTransformRequestMessage XML)
Auth:          Authorization: Bearer <hub token>   or transform setting  hub.token
Local transform (Maltego Desktop → New Local Transform):
  command:  node
  params:   scripts/maltego-local-transform.mjs <transformId>
  env:      HUB_URL=http://127.0.0.1:<port>  HUB_API_TOKEN=<token>`}
                </pre>
                <table className="w-full font-mono text-[11px]">
                  <tbody>
                    {transforms.map((t) => (
                      <tr key={t.id} className="border-t border-[color:var(--ghost-line)]">
                        <td className="p-1 text-[color:var(--ghost-ink)]">{t.id}</td>
                        <td className="p-1">{t.kind}</td>
                        <td className="p-1 text-[color:var(--ghost-dim)]">{t.inputTypes.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside className="ghost-glass space-y-2 p-3 text-xs" data-testid="intel-graph-inspector">
            {!selected ? (
              <div className="text-[color:var(--ghost-dim)]">Select a node (3D web, Kanban or table) to inspect it and run transforms.</div>
            ) : (
              <>
                <div>
                  <div className="ghost-label">{selected.type}</div>
                  <div className="break-all text-sm text-[color:var(--ghost-ink)]" data-testid="inspector-label">
                    {selected.label}
                  </div>
                  <div className="font-mono text-[10px] text-[color:var(--ghost-dim)]">sources: {selected.sources.join(", ")}</div>
                </div>
                <div className="flex items-center gap-1">
                  <select className="ghost-input" value={selected.lane} onChange={(e) => moveLane(selected.id, e.target.value as KanbanLane)} data-testid="inspector-lane">
                    {KANBAN_LANES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="ghost-btn danger" onClick={() => void post({ action: "delete-node", id: selected.id }, () => "deleted").then(() => setSelectedId(null))}>
                    <Trash2 size={12} />
                  </button>
                </div>
                <button type="button" className="ghost-btn w-full" data-on="true" disabled={busy} onClick={() => void runFanout({ id: selected.id })} data-testid="inspector-fanout">
                  <Share2 size={12} className="mr-1 inline" />
                  Fan out from this node ({applicable.filter((t) => t.configured !== false).length} ready / {applicable.length})
                </button>
                <div>
                  <div className="ghost-label">Transforms</div>
                  {applicable.length === 0 && <div className="text-[color:var(--ghost-faint)]">none for {selected.type}</div>}
                  <div className="flex flex-col gap-1">
                    {applicable.map((t) => (
                      <button key={t.id} type="button" className="ghost-btn text-left" disabled={busy || t.configured === false} title={t.configured === false ? `needs key: ${(t.missing || []).join(", ")}` : t.description} onClick={() => void post({ action: "transform", id: selected.id, transform: t.id }, (d) => `${t.name}: +${d.added} nodes, +${d.edges} edges ${(d.messages as string[] | undefined)?.join("; ") || ""}`)} data-testid={`transform-${t.id}`}>
                        {t.name}{" "}
                        <span className="text-[9px] text-[color:var(--ghost-faint)]">
                          ({t.provider ? `${t.provider} · ` : ""}
                          {t.cost || t.kind})
                        </span>
                        {t.configured === false && <span className="ml-1 text-[9px] text-amber-300">needs key: {(t.missing || []).join(", ")}</span>}
                      </button>
                    ))}
                  </div>
                </div>
                {Object.keys(selected.props).length > 0 && (
                  <div>
                    <div className="ghost-label">Properties</div>
                    <dl className="max-h-48 overflow-auto font-mono text-[10px]">
                      {Object.entries(selected.props).map(([k, v]) => (
                        <div key={k} className="flex gap-1">
                          <dt className="shrink-0 text-[color:var(--ghost-dim)]">{k}:</dt>
                          <dd className="break-all">{/^https?:\/\//.test(v) ? <a className="underline" href={v} target="_blank" rel="noreferrer noopener">{v}</a> : v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                <div>
                  <div className="ghost-label">Links ({neighbors.length})</div>
                  <ul className="max-h-56 space-y-0.5 overflow-auto">
                    {neighbors.slice(0, 200).map(({ e, other }) => (
                      <li key={e.id}>
                        <button type="button" className="text-left hover:underline" onClick={() => setSelectedId(other!.id)}>
                          <span className="text-[color:var(--ghost-dim)]">{e.source === selected.id ? "→" : "←"} {e.label}</span> {other!.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
            {msg && (
              <div className="border-t border-[color:var(--ghost-line)] pt-1 font-mono text-[11px] text-amber-200" data-testid="intel-graph-msg">
                {msg}
              </div>
            )}
          </aside>
        </div>
        <div className="text-[10px] text-[color:var(--ghost-faint)]">
          Proprietary Singular/ty Intel Graph · Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Maltego is a trademark of Maltego Technologies GmbH; not affiliated.
        </div>
      </div>
    </SuiteShell>
  )
}
