"use client"

import { useState } from "react"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Badge } from "@/components/ui/badge"
import { Search, AlertTriangle, Shield, Calendar } from "lucide-react"

type BreachData = {
  id: string
  service: string
  breachDate: string
  leakedData: string[]
  affectedAccounts: number
  verified: boolean
}

export function LeakMonitor() {
  const [query, setQuery] = useState("")
  const [isScanning, setIsScanning] = useState(false)
  const [hasScanned, setHasScanned] = useState(false)
  const [breaches, setBreaches] = useState<BreachData[]>([])

  const [notes, setNotes] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  // Real lookup: GET /api/live/leaks (lib/live/leaks.ts — HIBP catalog, plus per-account when a key is configured)
  const handleScan = async () => {
    if (!query.trim()) return
    setIsScanning(true)
    setError(null)
    try {
      const r = await fetch(`/api/live/leaks?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" })
      const body = await r.json().catch(() => ({}))
      if (r.status >= 400 || body.ok === false) {
        setBreaches([])
        setNotes([])
        setError(body.error || `HTTP ${r.status}`)
      } else {
        setBreaches(Array.isArray(body.breaches) ? body.breaches : [])
        setNotes(Array.isArray(body.notes) ? body.notes : [])
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "network error")
    } finally {
      setHasScanned(true)
      setIsScanning(false)
    }
  }

  const formatNumber = (num: number) => {
    return num.toLocaleString()
  }

  return (
    <Card className="w-full shadow-md">
      <CardHeader>
        <CardTitle className="text-xl font-bold">Data Breach Monitor</CardTitle>
      </CardHeader>
      <CardContent>
        {error && <div className="mb-3 text-sm text-red-600">Lookup failed: {error}</div>}
        {notes.length > 0 && (
          <ul className="mb-3 text-xs text-gray-500 list-disc pl-4">
            {notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        <div className="flex space-x-2 mb-4">
          <Input
            placeholder="Enter email address or domain"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1"
          />
          <Button onClick={handleScan} disabled={isScanning || !query.trim()} className="whitespace-nowrap">
            {isScanning ? "Scanning..." : "Scan for Leaks"}
            <Search className="ml-2 h-4 w-4" />
          </Button>
        </div>

        {hasScanned && (
          <div className="mt-4">
            {breaches.length > 0 ? (
              <>
                <div className="mb-3 flex items-center text-red-600">
                  <AlertTriangle className="mr-2 h-5 w-5" />
                  <span className="font-medium">
                    Found {breaches.length} breach{breaches.length !== 1 ? "es" : ""} for {query}
                  </span>
                </div>
                <ScrollArea className="h-[300px] pr-4">
                  <div className="space-y-4">
                    {breaches.map((breach) => (
                      <div key={breach.id} className="p-4 border border-red-100 rounded-lg bg-red-50">
                        <div className="flex justify-between items-start mb-2">
                          <div className="font-medium text-lg">{breach.service}</div>
                          {breach.verified ? (
                            <Badge className="bg-red-500">Verified</Badge>
                          ) : (
                            <Badge variant="outline" className="text-orange-500 border-orange-500">
                              Unverified
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center text-sm text-gray-700 mb-2">
                          <Calendar className="mr-1 h-4 w-4 text-gray-500" />
                          Breach date: {breach.breachDate}
                        </div>

                        <div className="text-sm text-gray-700 mb-2">
                          <span className="font-medium">Affected accounts:</span>{" "}
                          {formatNumber(breach.affectedAccounts)}
                        </div>

                        <div className="text-sm text-gray-700">
                          <span className="font-medium">Compromised data:</span>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {breach.leakedData.map((data, index) => (
                              <Badge key={index} variant="outline" className="bg-white">
                                {data}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Shield className="h-12 w-12 text-green-500 mb-2" />
                <h3 className="text-lg font-medium text-green-700">No breaches found</h3>
                <p className="text-sm text-gray-500 max-w-md mt-1">
                  {error
                    ? "The lookup did not complete, so this is not a clean result."
                    : `The live sources returned no breach records for ${query}. See the notes above for what each source covers.`}
                </p>
              </div>
            )}
          </div>
        )}
      </CardContent>
      <CardFooter className="pt-0 text-xs text-gray-500">
        Data source: GET /api/live/leaks (Have I Been Pwned catalog, XposedOrNot for emails; HIBP per-account only with a hub HIBP key)
      </CardFooter>
    </Card>
  )
}
