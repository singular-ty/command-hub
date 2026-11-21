"use client"

import { useState } from "react"
import { Shield, Database, Globe, Server, Lock } from "lucide-react"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

// Shapes returned by GET /api/live/recon (lib/live/recon.ts)
type DnsRecord = {
  type: string
  name: string
  value: string
  ttl: number | null
}

type Subdomain = {
  name: string
  ip: string
  status: "seen-in-ct-logs" | "active" | "inactive"
  lastSeen: string | null
}

type Certificate = {
  issuer: string
  validFrom: string
  validTo: string
  domains: string[]
}

type ScanResult = {
  backend?: string
  domain: string
  timestamp: string
  dnsRecords: DnsRecord[]
  subdomains: Subdomain[]
  certificates: Certificate[]
  technologies: string[]
  ports: { port: number; service: string; state: string }[]
}

export function ReconScanner() {
  const [domain, setDomain] = useState("")
  const [isScanning, setIsScanning] = useState(false)
  const [scanResults, setScanResults] = useState<ScanResult | null>(null)

  const [scanError, setScanError] = useState<string | null>(null)

  // Real passive recon: DNS, RDAP, crt.sh certificate transparency, InternetDB, HTTP — GET /api/live/recon.
  const runScan = async () => {
    const target = domain.trim()
    if (!target) return
    setIsScanning(true)
    setScanError(null)
    setScanResults(null)
    try {
      const r = await fetch(`/api/live/recon?q=${encodeURIComponent(target)}`, { cache: "no-store" })
      const j = (await r.json().catch(() => ({}))) as Partial<ScanResult> & { ok?: boolean; error?: string }
      if (!r.ok || j.ok === false) {
        setScanError(j.error || `Recon failed: HTTP ${r.status}`)
        return
      }
      setScanResults({
        backend: j.backend,
        domain: j.domain || target,
        timestamp: j.timestamp ? new Date(j.timestamp).toLocaleString() : new Date().toLocaleString(),
        dnsRecords: j.dnsRecords || [],
        subdomains: j.subdomains || [],
        certificates: j.certificates || [],
        technologies: j.technologies || [],
        ports: j.ports || [],
      })
    } catch (e) {
      setScanError(`Recon failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setIsScanning(false)
    }
  }

  return (
    <Card className="w-full shadow-md border-gray-200">
      <CardHeader className="pb-4">
        <CardTitle className="text-xl flex items-center gap-2">
          <Shield className="h-5 w-5 text-blue-500" />
          Passive Reconnaissance Scanner
        </CardTitle>
        <CardDescription>Gather intelligence without direct target interaction</CardDescription>
      </CardHeader>

      <CardContent>
        <div className="flex gap-2 mb-4">
          <div className="relative flex-grow">
            <Globe className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-500" />
            <Input
              type="text"
              placeholder="example.com"
              className="pl-9"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void runScan()}
            />
          </div>
          <Button onClick={() => void runScan()} disabled={!domain || isScanning} className="whitespace-nowrap">
            {isScanning ? "Scanning..." : "Run Passive Scan"}
          </Button>
        </div>

        {scanError && <div className="mt-4 text-sm text-red-500">{scanError}</div>}

        {scanResults && (
          <div className="mt-4">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-sm font-medium">
                Results for <span className="font-bold">{scanResults.domain}</span>
              </h3>
              <Badge variant="outline" className="text-xs">
                {scanResults.timestamp}
              </Badge>
            </div>

            <Tabs defaultValue="subdomains">
              <TabsList className="grid grid-cols-4 mb-2">
                <TabsTrigger value="subdomains">Subdomains</TabsTrigger>
                <TabsTrigger value="dns">DNS</TabsTrigger>
                <TabsTrigger value="certs">Certificates</TabsTrigger>
                <TabsTrigger value="tech">Technologies</TabsTrigger>
              </TabsList>

              <ScrollArea className="h-[300px] rounded-md border p-4">
                <TabsContent value="subdomains" className="mt-0">
                  <div className="space-y-2">
                    {scanResults.subdomains.map((sub, i) => (
                      <div key={i} className="flex justify-between items-center p-2 bg-gray-50 rounded-md">
                        <div className="flex items-center gap-2">
                          <Server className="h-4 w-4 text-gray-500" />
                          <span className="font-mono text-sm">{sub.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-500">{sub.ip}</span>
                          <Badge variant={sub.status === "active" ? "default" : "secondary"} className="text-xs">
                            {sub.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>

                <TabsContent value="dns" className="mt-0">
                  <Accordion type="single" collapsible className="w-full">
                    {scanResults.dnsRecords.map((record, i) => (
                      <AccordionItem key={i} value={`item-${i}`}>
                        <AccordionTrigger className="py-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="font-mono">
                              {record.type}
                            </Badge>
                            <span className="text-sm">{record.name}</span>
                          </div>
                        </AccordionTrigger>
                        <AccordionContent>
                          <div className="bg-gray-50 p-2 rounded-md">
                            <div className="font-mono text-sm break-all">{record.value}</div>
                            <div className="text-xs text-gray-500 mt-1">TTL: {record.ttl ?? "not reported"}</div>
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                </TabsContent>

                <TabsContent value="certs" className="mt-0">
                  <div className="space-y-4">
                    {scanResults.certificates.map((cert, i) => (
                      <div key={i} className="border rounded-md p-3">
                        <div className="flex items-center gap-2 mb-2">
                          <Lock className="h-4 w-4 text-green-500" />
                          <span className="font-medium text-sm">{cert.issuer}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs mb-2">
                          <div>Valid From: {cert.validFrom}</div>
                          <div>Valid To: {cert.validTo}</div>
                        </div>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {cert.domains.map((domain, j) => (
                            <Badge key={j} variant="outline" className="text-xs">
                              {domain}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>

                <TabsContent value="tech" className="mt-0">
                  <div className="mb-4">
                    <h4 className="text-sm font-medium mb-2">Technologies Detected</h4>
                    <div className="flex flex-wrap gap-1">
                      {scanResults.technologies.map((tech, i) => (
                        <Badge key={i} className="text-xs">
                          {tech}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <h4 className="text-sm font-medium mb-2">Open Ports</h4>
                  <div className="space-y-2">
                    {scanResults.ports.map((port, i) => (
                      <div key={i} className="flex justify-between items-center p-2 bg-gray-50 rounded-md">
                        <div className="flex items-center gap-2">
                          <Database className="h-4 w-4 text-gray-500" />
                          <span className="font-mono text-sm">{port.port}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs">{port.service}</span>
                          <Badge variant={port.state === "open" ? "default" : "secondary"} className="text-xs">
                            {port.state}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </ScrollArea>
            </Tabs>
          </div>
        )}
      </CardContent>

      <CardFooter className="flex justify-between text-xs text-gray-500 pt-2">
        <div>Data sources: {scanResults?.backend || "live OSINT via /api/live/recon (DNS, RDAP, crt.sh, InternetDB, HTTP)"}</div>
        <div>Passive scan only - no direct target interaction</div>
      </CardFooter>
    </Card>
  )
}
