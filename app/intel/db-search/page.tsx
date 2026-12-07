"use client"

/**
 * /intelligence/db-search — JSONPath + read-only SQL console in Ghostlight style.
 * Talks only to /api/db-search/* (hub-token gated). Never shows canned results.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { useCallback, useEffect, useMemo, useState } from "react"
import { Database, FileJson, RefreshCw, Search, Server, ServerOff, Trash2, Upload } from "lucide-react"
import { SuiteShell, SuiteNavLink } from "@/components/offsec/suite-shell"
import type { DbSearchStatus, JsonDocMeta } from "@/lib/db-search/types"

type Tab = "json" | "sql" | "help"

export default function DbSearchPage() {
  const [token, setToken] = useState("")
  const [tab, setTab] = useState<Tab>("json")
  const [status, setStatus] = useState<DbSearchStatus | null>(null)
  const [statusErr, setStatusErr] = useState("")
  const [docs, setDocs] = useState<JsonDocMeta[]>([])
  const [docId, setDocId] = useState("")
  const [expression, setExpression] = useState("$.*")
  const [mode, setMode] = useState<"path" | "text">("path")
  const [jsonOut, setJsonOut] = useState("")
  const [sqlText, setSqlText] = useState("SELECT 1 AS ok")
  const [dialect, setDialect] = useState<"auto" | "postgres" | "sqlite">("auto")
  const [sqlOut, setSqlOut] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")
  const [publish, setPublish] = useState(false)

  const auth = useCallback((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token])

  const load = useCallback(async () => {
    setStatusErr("")
    setMsg("")
    try {
      const r = await fetch("/api/db-search/status", { headers: auth(), cache: "no-store" })
      const d = await r.json()
      if (!r.ok) {
        setStatus(null)
        setStatusErr(d.error || `HTTP ${r.status}`)
        return
      }
      setStatus(d as DbSearchStatus)
      const jr = await fetch("/api/db-search/json", { headers: auth(), cache: "no-store" })
      const jd = await jr.json()
      if (jr.ok && Array.isArray(jd.docs)) {
        setDocs(jd.docs)
        if (!docId && jd.docs[0]) setDocId(jd.docs[0].id)
      }
    } catch (e) {
      setStatus(null)
      setStatusErr((e as Error).message)
    }
  }, [auth, docId])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("hubApiToken") || ""
      if (saved) {
        setToken(saved)
        ;(window as unknown as { __HUB_API_TOKEN__?: string }).__HUB_API_TOKEN__ = saved
      }
    } catch { /* ignore */ }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pgOk = status?.sql.postgres.configured === true
  const sq = status?.sql.sqlite
  const sqOk = sq?.configured === true && sq.exists === true
  const anySql = pgOk || sqOk

  const onUpload = async (file: File | null) => {
    if (!file) return
    setBusy(true)
    setMsg("")
    try {
      const text = await file.text()
      const r = await fetch("/api/db-search/json", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ action: "upload", name: file.name, json: text }),
      })
      const d = await r.json()
      if (!r.ok || !d.ok) {
        setMsg(d.error || `HTTP ${r.status}`)
        return
      }
      setMsg(`Uploaded ${d.meta.name} (${d.meta.bytes} bytes)`)
      setDocId(d.meta.id)
      await load()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const onDeleteDoc = async () => {
    if (!docId) return
    setBusy(true)
    try {
      const r = await fetch("/api/db-search/json", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ action: "delete", id: docId }),
      })
      const d = await r.json()
      if (!r.ok) setMsg(d.error || `HTTP ${r.status}`)
      else {
        setMsg(`Deleted ${docId}`)
        setDocId("")
        setJsonOut("")
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  const runJson = async () => {
    setBusy(true)
    setJsonOut("")
    setMsg("")
    try {
      const r = await fetch("/api/db-search/query", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ kind: "json", docId, expression, mode, publish }),
      })
      const d = await r.json()
      setJsonOut(JSON.stringify(d, null, 2))
      if (!r.ok) setMsg(d.error || `HTTP ${r.status}`)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const runSql = async () => {
    setBusy(true)
    setSqlOut("")
    setMsg("")
    try {
      const r = await fetch("/api/db-search/query", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth() },
        body: JSON.stringify({ kind: "sql", sql: sqlText, dialect, publish }),
      })
      const d = await r.json()
      setSqlOut(JSON.stringify(d, null, 2))
      if (!r.ok) setMsg(d.detail || d.error || `HTTP ${r.status}`)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const statusLine = useMemo(() => {
    if (statusErr) return statusErr
    if (!status) return "checking…"
    return `json docs: ${status.json.docCount} · postgres: ${pgOk ? status.sql.postgres.host : "not configured"} · sqlite: ${sqOk ? status.sql.sqlite.path : "not configured"}`
  }, [status, statusErr, pgOk, sqOk])

  return (
    <SuiteShell
      title="DB Search Suite"
      status="real"
      nav={
        <>
          <SuiteNavLink href="/intel/osint?tab=osint" label="OSINT" />
          <SuiteNavLink href="/intel/osint?tab=shodan" label="Shodan" />
          <SuiteNavLink href="/offsec/iky" label="iKy" />
          <SuiteNavLink href="/offsec/graph" label="Entity Graph" />
          <SuiteNavLink href="/dev/editors?tab=json" label="JSON Manager (legacy)" />
          <SuiteNavLink href="/signal/frame" label="SignalFrame" />
        </>
      }
    >
      <div className="space-y-3" data-testid="db-search-page">
        <div className="flex items-start gap-2 rounded border border-amber-700 bg-amber-950/30 p-2 text-xs text-amber-100" data-testid="db-search-legal">
          <Database size={16} className="mt-0.5 shrink-0" />
          <div>
            <strong>Read-only operator console.</strong> JSONPath over uploaded documents, and parameterized SELECT/WITH/EXPLAIN
            against a database <em>you</em> configure. No canned results — if nothing is configured, the page says so.
            Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
          </div>
        </div>

        <div className="grid gap-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs md:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label className="ghost-label">Hub API token</label>
            <input
              type="password"
              className="ghost-input"
              placeholder="Hub API token"
              value={token}
              onChange={(e) => {
                const v = e.target.value
                setToken(v)
                try {
                  window.localStorage.setItem("hubApiToken", v)
                  ;(window as unknown as { __HUB_API_TOKEN__?: string }).__HUB_API_TOKEN__ = v
                } catch { /* ignore */ }
              }}
              data-testid="db-search-token"
            />
            <button type="button" className="ghost-btn mt-1 self-start" onClick={() => void load()}>
              <RefreshCw size={12} className="mr-1 inline" />
              Refresh
            </button>
          </div>
          <div className="ghost-glass p-2 md:col-span-2" data-testid="db-search-status">
            {statusErr ? (
              <div className="flex items-center gap-2 text-red-300">
                <ServerOff size={14} />
                Hub said: {statusErr}. Enter the hub token and press refresh.
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-emerald-300">
                  <Server size={14} />
                  DB Search status
                </div>
                <div className="font-mono text-[11px] text-[color:var(--ghost-dim)]">{statusLine}</div>
                {!anySql && status && (
                  <div className="text-amber-200" data-testid="db-search-no-db">
                    No SQL database configured. Set <code>DB_SEARCH_DATABASE_URL</code> (Postgres/Supabase) or{" "}
                    <code>DB_SEARCH_SQLITE_PATH</code>, then restart the hub.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {(["json", "sql", "help"] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              className="ghost-btn"
              data-on={tab === t ? "true" : undefined}
              onClick={() => setTab(t)}
              data-testid={`db-search-tab-${t}`}
            >
              {t === "json" ? "JSON search" : t === "sql" ? "SQL console" : "Help / collab"}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1 text-[11px] text-[color:var(--ghost-dim)]">
            <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
            Publish summary to WhisperMesh
          </label>
        </div>

        {tab === "json" && (
          <div className="space-y-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs" data-testid="db-search-json">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <label className="ghost-label">Document</label>
                <select className="ghost-input !w-64" value={docId} onChange={(e) => setDocId(e.target.value)} data-testid="db-search-doc">
                  <option value="">— none uploaded —</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.bytes} B)
                    </option>
                  ))}
                </select>
              </div>
              <label className="ghost-btn cursor-pointer">
                <Upload size={12} className="mr-1 inline" />
                Upload JSON
                <input
                  type="file"
                  accept="application/json,.json,.jsonl"
                  className="hidden"
                  onChange={(e) => void onUpload(e.target.files?.[0] || null)}
                />
              </label>
              <button type="button" className="ghost-btn danger" disabled={!docId || busy} onClick={() => void onDeleteDoc()}>
                <Trash2 size={12} className="mr-1 inline" />
                Delete
              </button>
              <div className="flex flex-col gap-1">
                <label className="ghost-label">Mode</label>
                <select className="ghost-input !w-28" value={mode} onChange={(e) => setMode(e.target.value as "path" | "text")}>
                  <option value="path">JSONPath</option>
                  <option value="text">Text search</option>
                </select>
              </div>
              <div className="flex min-w-[16rem] flex-1 flex-col gap-1">
                <label className="ghost-label">{mode === "path" ? "Expression" : "Needle"}</label>
                <input
                  className="ghost-input"
                  value={expression}
                  onChange={(e) => setExpression(e.target.value)}
                  placeholder={mode === "path" ? "$.users[*].email" : "substring"}
                  data-testid="db-search-expr"
                />
              </div>
              <button type="button" className="ghost-btn" data-on="true" disabled={!docId || busy} onClick={() => void runJson()} data-testid="db-search-run-json">
                <Search size={12} className="mr-1 inline" />
                Run
              </button>
            </div>
            <div className="text-[10px] text-[color:var(--ghost-faint)]">
              <FileJson size={11} className="mr-1 inline" />
              Supports <code>$</code>, <code>.key</code>, <code>[n]</code>, <code>[*]</code>, <code>[start:end]</code>, <code>..key</code>,{" "}
              <code>[?(@.x==1)]</code>. Docs stored under <code>local-data/db-search/json/</code>.
            </div>
            <pre className="max-h-[28rem] overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/80 p-2 font-mono text-[11px] text-[color:var(--ghost-ink)]" data-testid="db-search-json-out">
              {jsonOut || "— results appear here —"}
            </pre>
          </div>
        )}

        {tab === "sql" && (
          <div className="space-y-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs" data-testid="db-search-sql">
            {!anySql && (
              <div className="rounded border border-amber-800 bg-amber-950/40 p-2 text-amber-100" data-testid="db-search-sql-unconfigured">
                No database configured. The console will return <code>no_db_configured</code> until you set a connection string.
              </div>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <label className="ghost-label">Dialect</label>
                <select className="ghost-input !w-36" value={dialect} onChange={(e) => setDialect(e.target.value as typeof dialect)} data-testid="db-search-dialect">
                  <option value="auto">auto</option>
                  <option value="postgres">postgres</option>
                  <option value="sqlite">sqlite</option>
                </select>
              </div>
              <button type="button" className="ghost-btn" data-on="true" disabled={busy} onClick={() => void runSql()} data-testid="db-search-run-sql">
                <Database size={12} className="mr-1 inline" />
                Run (read-only)
              </button>
            </div>
            <textarea
              className="ghost-input min-h-[8rem] w-full font-mono"
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              data-testid="db-search-sql-text"
            />
            <div className="text-[10px] text-[color:var(--ghost-faint)]">
              Allowed: SELECT / WITH / EXPLAIN / SHOW / VALUES / safe PRAGMA. Mutations are blocked. Params via the API as{" "}
              <code>params: []</code>.
            </div>
            <pre className="max-h-[28rem] overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/80 p-2 font-mono text-[11px] text-[color:var(--ghost-ink)]" data-testid="db-search-sql-out">
              {sqlOut || "— results appear here —"}
            </pre>
          </div>
        )}

        {tab === "help" && (
          <div className="space-y-2 rounded border border-[color:var(--ghost-line)] bg-black/50 p-3 text-xs" data-testid="db-search-help">
            <p>
              Shared query API (hub-token gated) — callable from terminals, command prompts, WhisperMesh, and SignalFrame collab
              windows:
            </p>
            <pre className="overflow-auto rounded border border-[color:var(--ghost-line)] bg-black/80 p-2 font-mono text-[11px]">
{`GET  /api/db-search/status
POST /api/db-search/query
  { "kind":"json", "docId":"…", "expression":"$.users[*]", "publish":true }
  { "kind":"sql",  "sql":"SELECT 1", "dialect":"auto", "params":[], "publish":true }

Terminal:
  dbsearch help
  dbsearch sql SELECT 1
  dbsearch json <docId> $.path

Env:
  DB_SEARCH_DATABASE_URL   (preferred Postgres/Supabase)
  DATABASE_URL / NEON_DATABASE_URL / SUPABASE_DB_URL
  DB_SEARCH_SQLITE_PATH    (or SQLITE_DATABASE_PATH)`}
            </pre>
            <p className="text-[color:var(--ghost-dim)]">
              When <code>publish</code> is true, a short summary (not raw rows) is posted to the SignalFrame / WhisperMesh team
              channel.
            </p>
          </div>
        )}

        {msg && (
          <div className="font-mono text-[11px] text-amber-200" data-testid="db-search-msg">
            {msg}
          </div>
        )}
      </div>
    </SuiteShell>
  )
}
