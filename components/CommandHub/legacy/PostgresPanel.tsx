"use client"

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Database, Table, Play, Download, Copy, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { speak } from "@/lib/audio"

/**
 * Vault-streams database explorer — real data only.
 *
 * Tables and row counts come from the hub's on-disk SQLite database
 * (GET /api/live/db → local-data/vault-streams/hub.sqlite). Queries run for real via
 * POST /api/live/db with the hub token (SQLite, or Postgres when POSTGRES_URL /
 * NEON_DATABASE_URL is set). Execution time is measured round-trip in this browser.
 * When the database or Postgres is not configured the panel says so; nothing is invented.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

interface TableSchema {
  name: string
  columns: {
    name: string
    type: string
    nullable: boolean
    isPrimary: boolean
    isForeign: boolean
  }[]
  rowCount: number
}

interface QueryResult {
  columns: string[]
  rows: unknown[][]
  executionTime: number
  affectedRows?: number
  backend: string
}

type Overview = {
  ok?: boolean
  sqlite?: { path: string; exists: boolean; schema?: { ok?: boolean; tables?: TableSchema[]; error?: string } }
  postgres?: { configured: boolean; note: string }
  error?: string
}

type Engine = "sqlite" | "postgres"

export default function PostgresPanel() {
  const [query, setQuery] = useState("SELECT * FROM hub_events ORDER BY id DESC LIMIT 10;")
  const [isExecuting, setIsExecuting] = useState(false)
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null)
  const [queryError, setQueryError] = useState<string | null>(null)
  const [selectedTable, setSelectedTable] = useState<string | null>(null)
  const [tables, setTables] = useState<TableSchema[]>([])
  const [overview, setOverview] = useState<Overview | null>(null)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [engine, setEngine] = useState<Engine>("sqlite")
  // HUB_API_TOKEN, held in memory only (never persisted).
  const [token, setToken] = useState("")

  const loadSchema = useCallback(async () => {
    try {
      const r = await fetch("/api/live/db", { cache: "no-store" })
      const j = (await r.json()) as Overview
      if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`)
      setOverview(j)
      setTables(j.sqlite?.schema?.tables ?? [])
      setOverviewError(j.sqlite?.schema?.ok === false ? j.sqlite.schema.error || "SQLite schema unavailable" : null)
    } catch (e) {
      setOverview(null)
      setTables([])
      setOverviewError(`Database not reachable: ${e instanceof Error ? e.message : String(e)}`)
    }
  }, [])

  useEffect(() => {
    void loadSchema()
  }, [loadSchema])

  const executeQuery = async () => {
    if (!query.trim()) return
    setIsExecuting(true)
    setQueryError(null)
    setQueryResult(null)
    speak("Executing query")
    const t0 = performance.now()
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" }
      if (token) headers.Authorization = `Bearer ${token}`
      const r = await fetch("/api/live/db", {
        method: "POST",
        headers,
        body: JSON.stringify({ sql: query, engine }),
        cache: "no-store",
      })
      const j = (await r.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        backend?: string
        configured?: boolean
        columns?: string[]
        rows?: unknown[][]
        rowCount?: number
        mutating?: boolean
        result?: { columns: string[]; rows: unknown[][]; rowCount: number | null; mutating: boolean }
      }
      const elapsed = (performance.now() - t0) / 1000
      if (r.status === 401) {
        setQueryError("Hub token required (HUB_API_TOKEN) to run SQL.")
        return
      }
      if (!r.ok || j.ok === false) {
        setQueryError(
          j.configured === false ? `Postgres not connected — ${j.error || "set POSTGRES_URL"}` : j.error || `HTTP ${r.status}`,
        )
        return
      }
      const res = j.result ?? { columns: j.columns ?? [], rows: j.rows ?? [], rowCount: j.rowCount ?? 0, mutating: !!j.mutating }
      const result: QueryResult = {
        columns: res.columns,
        rows: res.rows,
        executionTime: elapsed,
        affectedRows: res.mutating ? (res.rowCount ?? 0) : undefined,
        backend: j.backend || engine,
      }
      setQueryResult(result)
      if (result.affectedRows !== undefined) {
        speak(`Query executed. ${result.affectedRows} rows affected.`)
        void loadSchema()
      } else {
        speak(`Query executed. Returned ${result.rows.length} rows.`)
      }
    } catch (e) {
      setQueryError(`Query failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setIsExecuting(false)
    }
  }

  const handleTableSelect = (tableName: string) => {
    setSelectedTable(tableName)
    setEngine("sqlite")
    setQueryResult(null)
    setQuery(`SELECT * FROM ${tableName} LIMIT 10;`)
  }

  const copyQuery = () => {
    navigator.clipboard.writeText(query)
    speak("Query copied to clipboard")
  }

  // Real CSV export of the rows actually returned.
  const exportResults = () => {
    if (!queryResult) return
    const esc = (v: unknown) => {
      const t = v === null || v === undefined ? "" : String(v)
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
    }
    const csv = [queryResult.columns.map(esc).join(","), ...queryResult.rows.map((r) => r.map(esc).join(","))].join("\n")
    const blob = new Blob([csv], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `vault-streams-query-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`
    a.click()
    URL.revokeObjectURL(url)
    speak("Exported query results")
  }

  return (
    <Card className="bg-dark-50 border-dark-300 shadow-lg h-full">
      <CardHeader className="border-b border-dark-300 bg-dark-100 flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Database className="h-5 w-5 text-blue-500" />
          Vault-Streams SQL Explorer
        </CardTitle>
        {queryResult && (
          <button
            onClick={exportResults}
            className="text-gray-400 hover:text-white transition-colors"
            title="Export Results"
          >
            <Download className="h-4 w-4" />
          </button>
        )}
      </CardHeader>
      <div className="flex flex-wrap items-center gap-2 border-b border-dark-300 bg-dark-100 px-3 py-2 text-xs">
        <select
          value={engine}
          onChange={(e) => setEngine(e.target.value as Engine)}
          className="bg-dark-300 border border-dark-400 rounded px-2 py-1"
          aria-label="Database engine"
        >
          <option value="sqlite">SQLite (hub.sqlite)</option>
          <option value="postgres" disabled={!overview?.postgres?.configured}>
            Postgres{overview?.postgres?.configured ? "" : " — not connected"}
          </option>
        </select>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="HUB_API_TOKEN (memory only)"
          className="bg-dark-300 border border-dark-400 rounded px-2 py-1 font-mono"
        />
        <button onClick={() => void loadSchema()} className="text-gray-400 hover:text-white" title="Reload schema">
          <RefreshCw className="h-3 w-3" />
        </button>
        <span className="text-gray-400">
          {overviewError
            ? overviewError
            : overview?.sqlite
              ? `SQLite ${overview.sqlite.exists ? "live" : "not created yet"} · ${tables.length} tables · Postgres ${
                  overview.postgres?.configured ? "configured" : "not connected — set POSTGRES_URL"
                }`
              : "Loading schema…"}
        </span>
      </div>
      <CardContent className="p-0 h-[500px] flex flex-col">
        <div className="flex h-full">
          <div className="w-1/4 border-r border-dark-300 overflow-y-auto">
            <div className="p-3 border-b border-dark-300 bg-dark-200">
              <h3 className="text-sm font-medium">Database Tables</h3>
            </div>
            {tables.length === 0 && (
              <div className="p-3 text-xs text-gray-400">{overviewError ? "No tables — database not reachable." : "No tables."}</div>
            )}
            {tables.map((table) => (
              <div
                key={table.name}
                className={`p-3 border-b border-dark-300 cursor-pointer hover:bg-dark-200 transition-colors ${
                  selectedTable === table.name ? "bg-dark-300" : ""
                }`}
                onClick={() => handleTableSelect(table.name)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center">
                    <Table className="h-4 w-4 mr-2 text-gray-400" />
                    <span>{table.name}</span>
                  </div>
                  <Badge className="bg-dark-400 text-gray-300">{table.rowCount}</Badge>
                </div>
              </div>
            ))}
          </div>

          <div className="w-3/4 flex flex-col">
            <div className="p-3 border-b border-dark-300 bg-dark-200">
              <div className="flex justify-between items-center mb-2">
                <h3 className="text-sm font-medium">SQL Query</h3>
                <div className="flex gap-2">
                  <button
                    onClick={copyQuery}
                    className="text-gray-400 hover:text-white transition-colors"
                    title="Copy Query"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => void executeQuery()}
                    disabled={isExecuting}
                    className="text-gray-400 hover:text-white transition-colors"
                    title="Execute Query"
                  >
                    <Play className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <textarea
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full h-24 bg-dark-300 border border-dark-400 rounded p-2 text-sm font-mono"
                spellCheck="false"
              />
            </div>

            <div className="flex-grow overflow-auto p-3">
              {isExecuting ? (
                <div className="flex items-center justify-center h-full">
                  <div className="flex items-center">
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    <span>Executing query...</span>
                  </div>
                </div>
              ) : queryError ? (
                <div className="bg-dark-200 p-3 rounded text-red-400 text-sm">{queryError}</div>
              ) : queryResult ? (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <h3 className="text-sm font-medium">Query Results</h3>
                    <Badge className="bg-dark-300 text-gray-300">
                      {queryResult.affectedRows !== undefined
                        ? `${queryResult.affectedRows} rows affected`
                        : `${queryResult.rows.length} rows`}{" "}
                      • {queryResult.executionTime.toFixed(3)}s round-trip • {queryResult.backend}
                    </Badge>
                  </div>

                  {queryResult.columns.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-dark-300">
                            {queryResult.columns.map((column, index) => (
                              <th key={index} className="border border-dark-400 p-2 text-left text-xs font-medium">
                                {column}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {queryResult.rows.map((row, rowIndex) => (
                            <tr key={rowIndex} className={rowIndex % 2 === 0 ? "bg-dark-200" : "bg-dark-300"}>
                              {row.map((cell, cellIndex) => (
                                <td key={cellIndex} className="border border-dark-400 p-2 text-xs font-mono">
                                  {cell === null ? <span className="text-gray-500">NULL</span> : String(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="bg-dark-200 p-3 rounded">
                      <div className="text-green-400">Query executed successfully.</div>
                      <div>{queryResult.affectedRows} rows affected.</div>
                    </div>
                  )}
                </div>
              ) : selectedTable ? (
                <div>
                  <h3 className="text-sm font-medium mb-2">Table Schema: {selectedTable}</h3>
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="bg-dark-300">
                        <th className="border border-dark-400 p-2 text-left text-xs font-medium">Column</th>
                        <th className="border border-dark-400 p-2 text-left text-xs font-medium">Type</th>
                        <th className="border border-dark-400 p-2 text-left text-xs font-medium">Nullable</th>
                        <th className="border border-dark-400 p-2 text-left text-xs font-medium">Constraints</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tables
                        .find((t) => t.name === selectedTable)
                        ?.columns.map((column, index) => (
                          <tr key={index} className={index % 2 === 0 ? "bg-dark-200" : "bg-dark-300"}>
                            <td className="border border-dark-400 p-2 text-xs font-mono">{column.name}</td>
                            <td className="border border-dark-400 p-2 text-xs font-mono">{column.type}</td>
                            <td className="border border-dark-400 p-2 text-xs">{column.nullable ? "YES" : "NO"}</td>
                            <td className="border border-dark-400 p-2 text-xs">
                              {column.isPrimary && (
                                <Badge className="bg-amber-900/20 text-amber-400 border-amber-500 mr-1">
                                  PRIMARY KEY
                                </Badge>
                              )}
                              {column.isForeign && (
                                <Badge className="bg-blue-900/20 text-blue-400 border-blue-500">FOREIGN KEY</Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-gray-400">
                  <Database className="h-12 w-12 mb-2 opacity-30" />
                  <p>Select a table or write a custom query</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
