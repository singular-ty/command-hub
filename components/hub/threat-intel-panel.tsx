"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Search, Shield, AlertTriangle, CheckCircle, XCircle } from "lucide-react"

interface ThreatResult {
  source: string
  status: "clean" | "suspicious" | "malicious" | "unknown"
  score?: number
  details?: string
}

export function ThreatIntelPanel() {
  const [query, setQuery] = useState("")
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<ThreatResult[]>([])

  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  // Real lookup through /api/threat-intel/analyze (server-side keys). No canned "clean" results.
  const runScan = async () => {
    if (!query) return
    setLoading(true)
    setError(null)
    setNote(null)
    setResults([])
    try {
      const res = await fetch("/api/threat-intel/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: query.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
      const rows: ThreatResult[] = (data.sources || []).map((s: Record<string, any>) => {
        const rep = typeof s.reputation === "number" ? s.reputation : undefined
        const status: ThreatResult["status"] =
          rep === undefined ? "unknown" : rep >= 80 ? "clean" : rep >= 40 ? "suspicious" : "malicious"
        return { source: String(s.source), status, score: rep, details: rep === undefined ? "no score" : `reputation ${rep}/100` }
      })
      setResults(rows)
      if (rows.length === 0) setNote((data.summary?.recommendations || [])[0] || "No source returned data.")
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  const getStatusIcon = (status: ThreatResult["status"]) => {
    switch (status) {
      case "clean":
        return <CheckCircle className="w-4 h-4 text-emerald-500" />
      case "suspicious":
        return <AlertTriangle className="w-4 h-4 text-amber-500" />
      case "malicious":
        return <XCircle className="w-4 h-4 text-red-500" />
      default:
        return <Shield className="w-4 h-4 text-gray-500" />
    }
  }

  const getStatusBadge = (status: ThreatResult["status"]) => {
    switch (status) {
      case "clean":
        return <Badge className="bg-emerald-600">CLEAN</Badge>
      case "suspicious":
        return <Badge className="bg-amber-600">SUSPICIOUS</Badge>
      case "malicious":
        return <Badge className="bg-red-600">MALICIOUS</Badge>
      default:
        return <Badge variant="outline">UNKNOWN</Badge>
    }
  }

  return (
    <Card className="bg-gray-900/50 border-gray-800">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-mono text-gray-400">THREAT INTELLIGENCE LOOKUP</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Enter public IP or domain..."
            className="bg-gray-800 border-gray-700 text-gray-200 font-mono"
            onKeyDown={(e) => e.key === "Enter" && runScan()}
          />
          <Button onClick={runScan} disabled={loading || !query} className="bg-cyan-600 hover:bg-cyan-700">
            {loading ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
          </Button>
        </div>

        {error && <div className="text-xs text-red-400 font-mono">Lookup failed: {error}</div>}
        {note && <div className="text-xs text-amber-400 font-mono">{note}</div>}

        {results.length > 0 && (
          <div className="space-y-2">
            {results.map((result, i) => (
              <div
                key={i}
                className="flex items-center justify-between p-3 bg-gray-800/50 rounded border border-gray-700"
              >
                <div className="flex items-center gap-3">
                  {getStatusIcon(result.status)}
                  <div>
                    <div className="text-sm font-mono text-gray-200">{result.source}</div>
                    <div className="text-xs text-gray-500">{result.details}</div>
                  </div>
                </div>
                {getStatusBadge(result.status)}
              </div>
            ))}
          </div>
        )}

        <div className="text-xs text-gray-600 font-mono">
          Backend: /api/threat-intel/analyze · VirusTotal • AbuseIPDB • GreyNoise • OTX • Censys (each needs a server key)
        </div>
      </CardContent>
    </Card>
  )
}
