"use client"

/**
 * /intelligence/investigator — Kanban Investigator: ops-style case files on an evidence-graded entity board.
 * Semantic zoom (keys 1–4 or +/-): Overview ↔ Board ↔ Entity dossier ↔ Graph (reuses the Intel Graph deck.gl 3D web).
 * Connections layer with neighborhood highlight, case-file panel (summary, timeline, evidence, open questions,
 * JSON/Markdown export). Cases start empty; a scope gate (public org / public figure / consented person) runs first.
 * Christian Wilford, Founder, Singular/ty Defense Solutions, LLC.
 */
import dynamic from "next/dynamic"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Crosshair, Download, FileText, Layers, Link2, Network, Plus, RefreshCw, Share2, ZoomIn, ZoomOut } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"
import { EntityBoard } from "@/components/investigator/board"
import { EntityDetail } from "@/components/investigator/entity-detail"
import { StateBadge, KindIcon } from "@/components/investigator/kinds"
import {
  BOARD_COLUMNS,
  COLUMN_LABEL,
  ENTITY_KINDS,
  EVIDENCE_STATES,
  SUBJECT_KINDS,
  caseStats,
  formatET,
  type BoardColumn,
  type InvestigatorCase,
} from "@/lib/investigator/model"
import { caseToIntelGraph } from "@/lib/investigator/intel-bridge"

const Graph3D = dynamic(() => import("@/components/intel-graph/graph-3d").then((m) => m.Graph3D), {
  ssr: false,
  loading: () => <div className="h-[560px] rounded border border-[color:var(--ghost-line)] bg-black" />,
})

const ZOOMS = ["overview", "board", "entity", "graph"] as const
type Zoom = (typeof ZOOMS)[number]
const ZOOM_LABEL: Record<Zoom, string> = { overview: "1 · Overview", board: "2 · Board", entity: "3 · Entity", graph: "4 · Graph" }
interface CaseRow {
  id: string
  title: string
  subject: string
  subjectKind: string
  updatedAt: string
  stats: ReturnType<typeof caseStats>
}

export default function InvestigatorPage() {
  const [token, setToken] = useState("")
  const [cases, setCases] = useState<CaseRow[]>([])
  const [c, setC] = useState<InvestigatorCase | null>(null)
  const [zoom, setZoom] = useState<Zoom>("board")
  const [sel, setSel] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  const [fileOpen, setFileOpen] = useState(false)
  const [panel, setPanel] = useState<"none" | "new-case" | "add" | "link">("none")
  const [err, setErr] = useState("")
  const [msg, setMsg] = useState("")

  const auth = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  const loadList = useCallback(
    async (tok = token) => {
      const r = await fetch("/api/investigator", { headers: tok ? { Authorization: `Bearer ${tok}` } : {}, cache: "no-store" })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return setErr(d.error || `HTTP ${r.status}`)
      setErr("")
      setCases(d.cases || [])
      return d.cases as CaseRow[]
    },
    [token],
  )
  const openCase = useCallback(
    async (id: string, tok = token) => {
      const r = await fetch(`/api/investigator?id=${encodeURIComponent(id)}`, { headers: tok ? { Authorization: `Bearer ${tok}` } : {}, cache: "no-store" })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return setErr(d.error || `HTTP ${r.status}`)
      setC(d.case)
      try {
        window.localStorage.setItem("investigatorCase", id)
      } catch {}
    },
    [token],
  )

  useEffect(() => {
    let saved = ""
    let savedCase = ""
    try {
      saved = window.localStorage.getItem("hubApiToken") || ""
      savedCase = window.localStorage.getItem("investigatorCase") || ""
    } catch {}
    const q = new URLSearchParams(window.location.search)
    const z = q.get("zoom") as Zoom | null
    if (z && (ZOOMS as readonly string[]).includes(z)) setZoom(z)
    if (q.get("file") === "1") setFileOpen(true)
    if (saved) setToken(saved)
    loadList(saved).then((list) => {
      const want = q.get("case") || savedCase || list?.[0]?.id
      if (want) openCase(want, saved).then(() => q.get("entity") && setSel(q.get("entity")))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      setErr("")
      const r = await fetch("/api/investigator", { method: "POST", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        setErr(`${d.error || r.status}${d.detail ? ` — ${d.detail}` : ""}`)
        return null
      }
      if (d.case) setC(d.case)
      return d
    },
    [auth],
  )

  const move = (id: string, column: BoardColumn) => c && act({ action: "update-entity", caseId: c.id, id, column })

  const select = useCallback(
    (id: string) => {
      if (linkFrom && c && id !== linkFrom) {
        const label = window.prompt("Relationship label", "related to")
        if (label) act({ action: "connect", caseId: c.id, from: linkFrom, to: id, label, state: "INFERRED", confidence: 0.5 })
        setLinkFrom(null)
      }
      setSel(id)
    },
    [linkFrom, c, act],
  )

  // ---- keyboard navigation
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return
      if (!c) return
      const zi = ZOOMS.indexOf(zoom)
      if (ev.key >= "1" && ev.key <= "4") return setZoom(ZOOMS[Number(ev.key) - 1])
      if (ev.key === "+" || ev.key === "=") return setZoom(ZOOMS[Math.min(zi + 1, 3)])
      if (ev.key === "-" || ev.key === "_") return setZoom(ZOOMS[Math.max(zi - 1, 0)])
      if (ev.key === "Escape") {
        if (linkFrom) return setLinkFrom(null)
        if (fileOpen) return setFileOpen(false)
        return setZoom(ZOOMS[Math.max(zi - 1, 0)])
      }
      if (ev.key === "f") return setFileOpen((v) => !v)
      if (ev.key === "n") return setPanel("add")
      if (ev.key === "c" && sel) return setLinkFrom(sel)
      if (ev.key === "Enter" && sel) return setZoom("entity")
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.key)) return
      ev.preventDefault()
      const cols = BOARD_COLUMNS.map((col) => c.entities.filter((e) => e.column === col).sort((a, b) => b.confidence - a.confidence))
      let ci = 0
      let ri = 0
      if (sel) {
        ci = cols.findIndex((l) => l.some((e) => e.id === sel))
        ri = ci >= 0 ? cols[ci].findIndex((e) => e.id === sel) : 0
        if (ci < 0) ci = 0
      }
      if (ev.shiftKey && sel && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
        const to = BOARD_COLUMNS[Math.min(Math.max(ci + (ev.key === "ArrowRight" ? 1 : -1), 0), BOARD_COLUMNS.length - 1)]
        return void move(sel, to)
      }
      if (ev.key === "ArrowDown") ri++
      if (ev.key === "ArrowUp") ri--
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        const dir = ev.key === "ArrowRight" ? 1 : -1
        let n = ci
        do n += dir
        while (n >= 0 && n < cols.length && cols[n].length === 0)
        if (n >= 0 && n < cols.length) ci = n
      }
      const col = cols[ci]
      if (!col.length) return
      ri = Math.min(Math.max(ri, 0), col.length - 1)
      setSel(col[ri].id)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, zoom, sel, linkFrom, fileOpen])

  const intel = useMemo(() => (c ? caseToIntelGraph(c) : null), [c])
  const stats = c ? caseStats(c) : null

  const download = async (format: "md" | "json") => {
    if (!c) return
    const r = await fetch(`/api/investigator?id=${c.id}&format=${format}`, { headers: auth() })
    if (!r.ok) return setErr(`export ${r.status}`)
    const blob = await r.blob()
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = `case-${c.subject.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.${format}`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <SuiteShell
      title="Kanban Investigator"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/intelligence/graph" label="Intel Graph" />
          <SuiteNavLink href="/intelligence/graph?view=timeline" label="Intel Timeline" />
          <SuiteNavLink href="/offsec/engagements" label="Engagements / scopes" />
        </>
      }
    >
      <div className="space-y-2" data-testid="investigator-page">
        {/* top bar */}
        <div className="flex flex-wrap items-center gap-2">
          <Crosshair size={16} className="text-[color:var(--ghost-accent)]" />
          <select
            className="ghost-input !w-auto min-w-[16rem] !text-[11px]"
            value={c?.id || ""}
            onChange={(e) => e.target.value && openCase(e.target.value)}
            aria-label="Case"
            data-testid="case-select"
          >
            <option value="">{cases.length ? "select case…" : "no cases yet"}</option>
            {cases.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title} · {x.subjectKind} · {x.stats.entities} entities
              </option>
            ))}
          </select>
          <button type="button" className="ghost-btn" onClick={() => setPanel(panel === "new-case" ? "none" : "new-case")}>
            <Plus size={12} /> New case
          </button>
          {c && (
            <>
              <div className="ml-2 flex items-center gap-0.5 rounded border border-[color:var(--ghost-line)] p-0.5" role="tablist" aria-label="Zoom level">
                <button type="button" className="ghost-icon-btn" onClick={() => setZoom(ZOOMS[Math.max(ZOOMS.indexOf(zoom) - 1, 0)])} aria-label="Zoom out">
                  <ZoomOut size={12} />
                </button>
                {ZOOMS.map((z) => (
                  <button key={z} type="button" role="tab" aria-selected={zoom === z} className={`ghost-btn !px-2 !py-0.5 !text-[10px] ${zoom === z ? "is-active" : ""}`} onClick={() => setZoom(z)} data-testid={`zoom-${z}`}>
                    {ZOOM_LABEL[z]}
                  </button>
                ))}
                <button type="button" className="ghost-icon-btn" onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.indexOf(zoom) + 1, 3)])} aria-label="Zoom in">
                  <ZoomIn size={12} />
                </button>
              </div>
              <button type="button" className="ghost-btn" onClick={() => setPanel(panel === "add" ? "none" : "add")}>
                <Layers size={12} /> Add card
              </button>
              <button type="button" className={`ghost-btn ${linkFrom ? "is-active" : ""}`} disabled={!sel} onClick={() => setLinkFrom(linkFrom ? null : sel)} title="C: connect selected card to the next card you click">
                <Link2 size={12} /> {linkFrom ? "pick target…" : "Connect"}
              </button>
              <button type="button" className={`ghost-btn ${fileOpen ? "is-active" : ""}`} onClick={() => setFileOpen(!fileOpen)} data-testid="toggle-case-file">
                <FileText size={12} /> Case file
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={async () => {
                  const d = await act({ action: "push-intel-graph", caseId: c.id })
                  if (d) setMsg(`Intel Graph: +${d.addedNodes} nodes, ${d.mergedNodes} merged, +${d.addedEdges} edges`)
                }}
                title="Merge this case into /intelligence/graph"
              >
                <Share2 size={12} /> Push to Intel Graph
              </button>
              <button type="button" className="ghost-icon-btn" onClick={() => openCase(c.id)} aria-label="Reload">
                <RefreshCw size={12} />
              </button>
            </>
          )}
          <input
            className="ghost-input ml-auto !w-44 !text-[10px]"
            type="password"
            placeholder="hub API token"
            value={token}
            onChange={(e) => {
              setToken(e.target.value)
              try {
                window.localStorage.setItem("hubApiToken", e.target.value)
              } catch {}
            }}
            onBlur={() => loadList()}
            aria-label="Hub API token"
          />
        </div>
        {err && <div className="rounded border border-[color:var(--ghost-danger)] px-2 py-1 font-mono text-[11px] text-[color:var(--ghost-danger)]">{err}</div>}
        {msg && <div className="font-mono text-[10px] text-[color:var(--ghost-dim)]">{msg}</div>}

        {panel === "new-case" && <NewCaseForm onCreate={async (b) => {
          const d = await act({ action: "create-case", ...b })
          if (d?.id) {
            setPanel("none")
            await loadList()
            await openCase(d.id)
          }
        }} />}
        {panel === "add" && c && <AddCardForm onAdd={async (b) => {
          const d = await act({ action: "add-entity", caseId: c.id, ...b })
          if (d?.id) setSel(d.id)
        }} />}

        {c && stats && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-[color:var(--ghost-line)] py-1 font-mono text-[10px] text-[color:var(--ghost-dim)]" data-testid="case-header">
            <span className="text-[12px] font-semibold tracking-wide text-[color:var(--ghost-ink)]">{c.title}</span>
            <span>subject: {c.subject} ({c.scope.subjectKind})</span>
            <span>{stats.entities} entities</span>
            <span>{stats.connections} links</span>
            <span>{stats.uniqueSources} sources</span>
            <span>mean conf {stats.meanConfidence}</span>
            <span className="flex gap-1">
              {EVIDENCE_STATES.map((s) => (stats.byState[s] ? <span key={s} className="flex items-center gap-0.5"><StateBadge state={s} compact />{stats.byState[s]}</span> : null))}
            </span>
            <span className="ml-auto">updated {formatET(c.updatedAt)}</span>
          </div>
        )}

        {c && (
          <div className={`grid gap-3 ${fileOpen ? "2xl:grid-cols-[1fr_440px] xl:grid-cols-[1fr_400px]" : ""}`}>
            <div className="min-w-0">
              {(zoom === "overview" || zoom === "board") && (
                <EntityBoard c={c} zoom={zoom} selectedId={sel} hoverId={hover} linkFrom={linkFrom} onSelect={select} onHover={setHover} onOpen={(id) => { setSel(id); setZoom("entity") }} onMove={move} />
              )}
              {zoom === "entity" && (sel ? <EntityDetail c={c} id={sel} onWalk={setSel} /> : <div className="text-[11px] text-[color:var(--ghost-faint)]">Select a card on the board first (Enter zooms in).</div>)}
              {zoom === "graph" && intel && (
                <div className="space-y-1" data-testid="investigator-graph">
                  <div className="flex items-center gap-2 font-mono text-[10px] text-[color:var(--ghost-dim)]">
                    <Network size={12} /> Intel Graph 3D web of this case · {intel.graph.nodes.length} nodes · {intel.graph.edges.length} edges · drag to orbit, click a node to select
                  </div>
                  <Graph3D
                    graph={intel.graph}
                    selectedId={sel ? intel.idMap.get(sel) || null : null}
                    onSelect={(n) => {
                      if (!n) return
                      for (const [eid, nid] of intel.idMap) if (nid === n.id) return setSel(eid)
                    }}
                    height={620}
                  />
                </div>
              )}
              <div className="mt-1 font-mono text-[9.5px] text-[color:var(--ghost-faint)]">
                keys: 1–4 / +− zoom · ←↑↓→ move selection · Shift+←/→ move card column · Enter dossier · C connect · N add card · F case file · Esc back
              </div>
            </div>
            {fileOpen && <CaseFile c={c} onDownload={download} act={act} onPick={(id) => { setSel(id); setZoom("entity") }} />}
          </div>
        )}
        {!c && !err && (
          <div className="ghost-glass p-4 text-[12px] text-[color:var(--ghost-dim)]">
            No case open. Create one with <b>New case</b> — organizations and public figures in their public role need a public-source note; cases about private persons are locked unless enabled on this host and backed by a self-audit or written consent.
          </div>
        )}
      </div>
    </SuiteShell>
  )
}

function NewCaseForm({ onCreate }: { onCreate: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState<Record<string, string | boolean>>({ subjectKind: "organization", subject: "", title: "", publicSourceNote: "", publicRole: "", basis: "self-audit", consentAttested: false, consentNote: "", consentRef: "", operator: "" })
  const set = (k: string, v: string | boolean) => setF((o) => ({ ...o, [k]: v }))
  const person = f.subjectKind === "person"
  return (
    <form className="ghost-glass grid gap-2 p-3 text-[11px] md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); onCreate(f) }} data-testid="new-case-form">
      <label className="space-y-0.5"><span className="ghost-label">Subject kind</span>
        <select className="ghost-input" value={String(f.subjectKind)} onChange={(e) => set("subjectKind", e.target.value)}>
          {SUBJECT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </label>
      <label className="space-y-0.5"><span className="ghost-label">Subject</span><input className="ghost-input" required value={String(f.subject)} onChange={(e) => set("subject", e.target.value)} /></label>
      <label className="space-y-0.5"><span className="ghost-label">Case title</span><input className="ghost-input" value={String(f.title)} onChange={(e) => set("title", e.target.value)} /></label>
      <label className="space-y-0.5"><span className="ghost-label">Operator</span><input className="ghost-input" value={String(f.operator)} onChange={(e) => set("operator", e.target.value)} /></label>
      {!person && <label className="space-y-0.5 md:col-span-2"><span className="ghost-label">Public-source note (which official/public records)</span><input className="ghost-input" value={String(f.publicSourceNote)} onChange={(e) => set("publicSourceNote", e.target.value)} /></label>}
      {f.subjectKind === "public-figure" && <label className="space-y-0.5 md:col-span-3"><span className="ghost-label">Public role examined</span><input className="ghost-input" value={String(f.publicRole)} onChange={(e) => set("publicRole", e.target.value)} /></label>}
      {person && (
        <>
          <label className="space-y-0.5"><span className="ghost-label">Basis</span>
            <select className="ghost-input" value={String(f.basis)} onChange={(e) => set("basis", e.target.value)}>
              <option value="self-audit">self-audit (I am the subject)</option>
              <option value="written-consent">written consent from the subject</option>
            </select>
          </label>
          <label className="space-y-0.5"><span className="ghost-label">Consent reference</span><input className="ghost-input" value={String(f.consentRef)} onChange={(e) => set("consentRef", e.target.value)} /></label>
          <label className="space-y-0.5 md:col-span-3"><span className="ghost-label">Consent / self-audit note</span><input className="ghost-input" value={String(f.consentNote)} onChange={(e) => set("consentNote", e.target.value)} /></label>
          <label className="flex items-center gap-2 md:col-span-3"><input type="checkbox" checked={f.consentAttested === true} onChange={(e) => set("consentAttested", e.target.checked)} /> I attest the subject is me, or has given written consent to this exposure audit. Logged to the scope audit chain.</label>
        </>
      )}
      <div className="md:col-span-3"><button type="submit" className="ghost-btn">Open case (runs scope gate)</button></div>
    </form>
  )
}

function AddCardForm({ onAdd }: { onAdd: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ kind: "organization", label: "", value: "", column: "", state: "SOURCE-BACKED", confidence: "0.8", role: "", source: "", summary: "" })
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }))
  return (
    <form
      className="ghost-glass grid gap-2 p-3 text-[11px] md:grid-cols-6"
      onSubmit={(e) => {
        e.preventDefault()
        onAdd({ kind: f.kind, label: f.label, value: f.value || undefined, column: f.column || undefined, state: f.state, confidence: Number(f.confidence), summary: f.summary || undefined, attrs: f.role ? { role: f.role } : undefined, sources: f.source ? [{ url: f.source }] : [] })
      }}
    >
      <label className="space-y-0.5"><span className="ghost-label">Kind</span><select className="ghost-input" value={f.kind} onChange={(e) => set("kind", e.target.value)}>{ENTITY_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
      <label className="space-y-0.5 md:col-span-2"><span className="ghost-label">Label</span><input className="ghost-input" required value={f.label} onChange={(e) => set("label", e.target.value)} /></label>
      <label className="space-y-0.5"><span className="ghost-label">Value</span><input className="ghost-input" value={f.value} onChange={(e) => set("value", e.target.value)} /></label>
      <label className="space-y-0.5"><span className="ghost-label">Column</span><select className="ghost-input" value={f.column} onChange={(e) => set("column", e.target.value)}><option value="">auto</option>{BOARD_COLUMNS.map((k) => <option key={k} value={k}>{COLUMN_LABEL[k]}</option>)}</select></label>
      <label className="space-y-0.5"><span className="ghost-label">Evidence</span><select className="ghost-input" value={f.state} onChange={(e) => set("state", e.target.value)}>{EVIDENCE_STATES.map((k) => <option key={k}>{k}</option>)}</select></label>
      <label className="space-y-0.5"><span className="ghost-label">Confidence 0–1</span><input className="ghost-input" type="number" min={0} max={1} step={0.05} value={f.confidence} onChange={(e) => set("confidence", e.target.value)} /></label>
      <label className="space-y-0.5"><span className="ghost-label">Public role (people)</span><input className="ghost-input" value={f.role} onChange={(e) => set("role", e.target.value)} /></label>
      <label className="space-y-0.5 md:col-span-2"><span className="ghost-label">Source URL</span><input className="ghost-input" type="url" value={f.source} onChange={(e) => set("source", e.target.value)} /></label>
      <label className="space-y-0.5 md:col-span-2"><span className="ghost-label">Summary</span><input className="ghost-input" value={f.summary} onChange={(e) => set("summary", e.target.value)} /></label>
      <div className="flex items-end"><button type="submit" className="ghost-btn">Add card</button></div>
    </form>
  )
}

function CaseFile({ c, onDownload, act, onPick }: { c: InvestigatorCase; onDownload: (f: "md" | "json") => void; act: (b: Record<string, unknown>) => Promise<unknown>; onPick: (id: string) => void }) {
  const [summary, setSummary] = useState(c.summary)
  const [q, setQ] = useState("")
  useEffect(() => setSummary(c.summary), [c.id, c.summary])
  const st = caseStats(c)
  const sources = new Map<string, { title?: string; n: number }>()
  for (const e of c.entities) for (const s of e.sources) sources.set(s.url, { title: s.title, n: (sources.get(s.url)?.n || 0) + 1 })
  const byId = new Map(c.entities.map((e) => [e.id, e]))
  return (
    <aside className="ghost-glass ghost-brackets flex max-h-[calc(100vh-200px)] flex-col overflow-auto p-3 text-[11px]" data-testid="case-file">
      <div className="flex items-center justify-between border-b border-[color:var(--ghost-line)] pb-1">
        <div>
          <div className="font-mono text-[9px] tracking-[0.25em] text-[color:var(--ghost-accent)]">CASE FILE · {c.scope.subjectKind.toUpperCase()} · PUBLIC SOURCES</div>
          <div className="text-[14px] font-semibold text-[color:var(--ghost-ink)]">{c.title}</div>
          <div className="font-mono text-[9px] text-[color:var(--ghost-faint)]">opened {formatET(c.createdAt)} · {c.id.slice(0, 8)}</div>
        </div>
        <div className="flex gap-1">
          <button type="button" className="ghost-btn !text-[10px]" onClick={() => onDownload("md")}><Download size={11} /> MD</button>
          <button type="button" className="ghost-btn !text-[10px]" onClick={() => onDownload("json")}><Download size={11} /> JSON</button>
        </div>
      </div>
      <div className="mt-2 rounded border border-[color:var(--ghost-line)] p-1.5 font-mono text-[9.5px] text-[color:var(--ghost-dim)]">
        scope: {c.scope.subjectKind === "person" ? `${c.scope.basis}, consent attested` : c.scope.publicSourceNote}
        <br />attested by {c.scope.operator} · {formatET(c.scope.attestedAt)}{c.scope.auditHash ? ` · audit ${c.scope.auditHash.slice(0, 12)}…` : ""}
      </div>

      <div className="ghost-label mt-3">Summary</div>
      <textarea className="ghost-input mt-1 min-h-[90px] !text-[11px] leading-relaxed" value={summary} onChange={(e) => setSummary(e.target.value)} onBlur={() => summary !== c.summary && act({ action: "set-summary", caseId: c.id, summary })} />

      <div className="mt-2 grid grid-cols-4 gap-1 text-center font-mono">
        {[["entities", st.entities], ["links", st.connections], ["sources", st.uniqueSources], ["open Qs", st.openQuestions]].map(([k, v]) => (
          <div key={String(k)} className="rounded border border-[color:var(--ghost-line)] py-1"><div className="text-[14px] text-[color:var(--ghost-ink)]">{v}</div><div className="text-[9px] text-[color:var(--ghost-faint)]">{k}</div></div>
        ))}
      </div>

      <div className="ghost-label mt-3">Timeline (ET)</div>
      <ol className="mt-1 border-l border-[color:var(--ghost-line)] pl-3">
        {[...c.timeline].sort((a, b) => a.at.localeCompare(b.at)).map((t) => (
          <li key={t.id} className="relative mb-1.5">
            <span className="absolute -left-[15px] top-1 h-1.5 w-1.5 rounded-full bg-[color:var(--ghost-accent)]" />
            <span className="font-mono text-[10px] text-[color:var(--ghost-accent)]">{formatET(t.at, false)}</span>{" "}
            <span className="text-[color:var(--ghost-ink)]">{t.title}</span>
            {t.entityId && byId.get(t.entityId) && (
              <button type="button" className="ml-1 font-mono text-[9px] text-[color:var(--ghost-dim)] hover:text-[color:var(--ghost-accent)]" onClick={() => onPick(t.entityId!)}>[{byId.get(t.entityId)!.label}]</button>
            )}
            {t.sourceUrl && <a className="ml-1 font-mono text-[9px] text-[color:var(--ghost-dim)] hover:underline" href={t.sourceUrl} target="_blank" rel="noreferrer noopener">src</a>}
          </li>
        ))}
        {!c.timeline.length && <li className="text-[color:var(--ghost-faint)]">—</li>}
      </ol>

      <div className="ghost-label mt-3">Open questions</div>
      <ul className="mt-1 space-y-1">
        {c.questions.map((x) => (
          <li key={x.id} className="flex gap-1.5">
            <span className={x.status === "answered" ? "text-[color:var(--ghost-dim)] line-through" : "text-[color:var(--ghost-ink)]"}>◇ {x.text}</span>
            {x.answer && <span className="text-[color:var(--ghost-dim)]">— {x.answer}</span>}
          </li>
        ))}
      </ul>
      <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (q.trim()) act({ action: "add-question", caseId: c.id, text: q }).then(() => setQ("")) }}>
        <input className="ghost-input !text-[10px]" placeholder="add open question…" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>

      <div className="ghost-label mt-3">Evidence list</div>
      <ol className="mt-1 list-decimal space-y-0.5 pl-4">
        {[...sources.entries()].map(([url, s]) => (
          <li key={url} className="break-all">
            <a href={url} target="_blank" rel="noreferrer noopener" className="text-[color:var(--ghost-accent)] hover:underline">{s.title || url}</a>
            <span className="ml-1 font-mono text-[9px] text-[color:var(--ghost-faint)]">×{s.n}</span>
          </li>
        ))}
      </ol>

      <div className="ghost-label mt-3">Verified</div>
      <ul className="mt-1 space-y-0.5">
        {c.entities.filter((e) => e.column === "verified").map((e) => (
          <li key={e.id} className="flex items-center gap-1"><KindIcon kind={e.kind} size={10} /> <button type="button" className="truncate hover:text-[color:var(--ghost-accent)]" onClick={() => onPick(e.id)}>{e.label}</button> <StateBadge state={e.state} compact /></li>
        ))}
      </ul>
    </aside>
  )
}
