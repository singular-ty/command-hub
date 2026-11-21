"use client"

import type React from "react"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import {
  CheckCircle,
  XCircle,
  Clock,
  RefreshCw,
  Database,
  Shield,
  Globe,
  Search,
  Radio,
  Cpu,
  Map,
  Terminal,
  Eye,
  MessageSquare,
  Users,
  Activity,
} from "lucide-react"
import { cn } from "@/lib/utils"

interface TestResult {
  id: string
  name: string
  category: string
  status: "pending" | "testing" | "success" | "error" | "warning"
  message: string
  responseTime?: number
  lastTested?: Date
  icon: React.ReactNode
  endpoint?: string
}

export function IntegrationTester() {
  const [testResults, setTestResults] = useState<TestResult[]>([
    {
      id: "postgres",
      name: "PostgreSQL Database",
      category: "Database",
      status: "pending",
      message: "Not tested",
      icon: <Database className="h-4 w-4" />,
      endpoint: process.env.POSTGRES_URL,
    },
    {
      id: "supabase",
      name: "Supabase",
      category: "Database",
      status: "pending",
      message: "Not tested",
      icon: <Database className="h-4 w-4" />,
      endpoint: process.env.NEXT_PUBLIC_SUPABASE_URL,
    },
    {
      id: "groq",
      name: "Groq AI",
      category: "AI/ML",
      status: "pending",
      message: "Not tested",
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      id: "xai",
      name: "xAI (Grok)",
      category: "AI/ML",
      status: "pending",
      message: "Not tested",
      icon: <Cpu className="h-4 w-4" />,
    },
    {
      id: "blob",
      name: "Vercel Blob Storage",
      category: "Storage",
      status: "pending",
      message: "Not tested",
      icon: <Database className="h-4 w-4" />,
    },
    {
      id: "terminal",
      name: "Terminal System",
      category: "Core",
      status: "pending",
      message: "Not tested",
      icon: <Terminal className="h-4 w-4" />,
    },
    {
      id: "3d-viz",
      name: "3D Visualizations",
      category: "Visualization",
      status: "pending",
      message: "Not tested",
      icon: <Eye className="h-4 w-4" />,
    },
    {
      id: "network-map",
      name: "Network Mapping",
      category: "Network",
      status: "pending",
      message: "Not tested",
      icon: <Map className="h-4 w-4" />,
    },
    {
      id: "threat-analysis",
      name: "Threat Analysis Engine",
      category: "Security",
      status: "pending",
      message: "Not tested",
      icon: <Shield className="h-4 w-4" />,
    },
    {
      id: "osint",
      name: "OSINT Framework",
      category: "Intelligence",
      status: "pending",
      message: "Not tested",
      icon: <Search className="h-4 w-4" />,
    },
    {
      id: "shodan",
      name: "Shodan Integration",
      category: "Intelligence",
      status: "pending",
      message: "Not tested",
      icon: <Globe className="h-4 w-4" />,
    },
    {
      id: "rtl-sdr",
      name: "RTL-SDR Interface",
      category: "Hardware",
      status: "pending",
      message: "Not tested",
      icon: <Radio className="h-4 w-4" />,
    },
    {
      id: "secure-messaging",
      name: "Secure Messaging",
      category: "Communication",
      status: "pending",
      message: "Not tested",
      icon: <MessageSquare className="h-4 w-4" />,
    },
    {
      id: "collaboration",
      name: "Collaboration System",
      category: "Communication",
      status: "pending",
      message: "Not tested",
      icon: <Users className="h-4 w-4" />,
    },
    {
      id: "self-healing",
      name: "Self-Healing Agent",
      category: "Core",
      status: "pending",
      message: "Not tested",
      icon: <Activity className="h-4 w-4" />,
    },
  ])

  const [isRunningTests, setIsRunningTests] = useState(false)
  const [testProgress, setTestProgress] = useState(0)

  // Test individual integration
  // Every check below is a real probe (server key presence, a live endpoint, or a browser
  // capability). Nothing waits on an artificial timer or reports success it did not measure.
  const testIntegration = async (integration: TestResult): Promise<TestResult> => {
    const startTime = Date.now()
    const done = (status: TestResult["status"], message: string, endpoint?: string): TestResult => ({
      ...integration,
      status,
      message,
      endpoint: endpoint ?? integration.endpoint,
      responseTime: Date.now() - startTime,
      lastTested: new Date(),
    })
    const getJson = async (url: string) => {
      const r = await fetch(url, { cache: "no-store" })
      const body = await r.json().catch(() => ({}))
      return { ok: r.ok, status: r.status, body: body as Record<string, any> }
    }
    const presence = async () => (await getJson("/api/system/env-presence")).body.present || {}
    const llmProvider = async (id: string, label: string) => {
      const { ok, body } = await getJson("/api/llm/status")
      if (!ok) return done("error", "LLM status endpoint failed", "/api/llm/status")
      const p = (body.chat || []).find((c: { id: string }) => c.id === id)
      if (!p) return done("warning", `${label} is not a known provider on this server`, "/api/llm/status")
      return p.configured
        ? done("warning", `${label} key configured (not live-tested)`, "/api/llm/status")
        : done("error", `${label} not configured — needs ${p.needs ?? "a key"}`, "/api/llm/status")
    }

    try {
      switch (integration.id) {
        case "postgres": {
          const p = await presence()
          return p.POSTGRES_URL || p.NEON_DATABASE_URL
            ? done("warning", "Postgres URL configured (connection is tested on query in the SQL explorer)", "/api/system/env-presence")
            : done("error", "Not configured — needs POSTGRES_URL or NEON_DATABASE_URL on the server", "/api/system/env-presence")
        }
        case "supabase": {
          const p = await presence()
          return p.NEXT_PUBLIC_SUPABASE_URL
            ? done("warning", "Supabase URL configured (not live-tested)", "/api/system/env-presence")
            : done("error", "Not configured — needs NEXT_PUBLIC_SUPABASE_URL + anon key", "/api/system/env-presence")
        }
        case "groq":
          return await llmProvider("groq", "Groq")
        case "xai":
          return await llmProvider("xai", "xAI (Grok)")
        case "blob": {
          const p = await presence()
          return p.BLOB_READ_WRITE_TOKEN
            ? done("warning", "Blob token configured (not live-tested)", "/api/system/env-presence")
            : done("error", "Not configured — needs BLOB_READ_WRITE_TOKEN", "/api/system/env-presence")
        }
        case "terminal": {
          const { ok, status } = await getJson("/api/live/sys")
          return ok
            ? done("success", "Live host telemetry responded (shell runs via /api/live/shell with the hub token)", "/api/live/sys")
            : done("error", `Live host endpoint returned HTTP ${status}`, "/api/live/sys")
        }
        case "3d-viz": {
          const canvas = document.createElement("canvas")
          const gl = canvas.getContext("webgl2") || canvas.getContext("webgl")
          return gl ? done("success", "WebGL available in this browser") : done("error", "WebGL not supported in this browser")
        }
        case "network-map": {
          const { ok, status } = await getJson("/api/live/net")
          return ok
            ? done("success", "Live network endpoint responded", "/api/live/net")
            : done("error", `Live network endpoint returned HTTP ${status}`, "/api/live/net")
        }
        case "threat-analysis": {
          const p = await presence()
          const keys = ["VIRUSTOTAL_API_KEY", "ABUSEIPDB_API_KEY", "GREYNOISE_API_KEY", "OTX_API_KEY", "CENSYS_API_ID"].filter((k) => p[k])
          return keys.length
            ? done("warning", `${keys.length}/5 threat-intel keys configured (not live-tested)`, "/api/threat-intel/analyze")
            : done("error", "No threat-intel keys configured — lookups return no data", "/api/threat-intel/analyze")
        }
        case "osint":
          return done("warning", "Live recon backend exists (DNS/RDAP/crt.sh/InternetDB); not probed here to avoid an outbound scan", "/api/live/recon")
        case "shodan": {
          const { ok, status, body } = await getJson("/api/shodan/status")
          return ok
            ? done("success", `Shodan API answered (plan: ${body.plan ?? "unknown"})`, "/api/shodan/status")
            : done("error", body.needs || body.error || `Shodan status HTTP ${status}`, "/api/shodan/status")
        }
        case "rtl-sdr":
          return done("warning", "Spectrum sweep needs the hub token and RTL-SDR hardware; not probed from this page", "/api/sigint/spectrum")
        case "secure-messaging":
          return done("error", "Not built: no secure-messaging transport is wired in the hub")
        case "collaboration":
          return done("error", "Not built: terminal sharing / collaboration has no transport")
        case "self-healing":
          return done("warning", "Self-healing endpoint exists (Commander-gated, token required); not probed from this page", "/api/self-healing")
        default:
          return done("error", "Unknown integration type")
      }
    } catch (error) {
      return done("error", `Test failed: ${error instanceof Error ? error.message : "Unknown error"}`)
    }
  }

  // Run all tests
  const runAllTests = async () => {
    setIsRunningTests(true)
    setTestProgress(0)

    for (let i = 0; i < testResults.length; i++) {
      const integration = testResults[i]

      // Update status to testing
      setTestResults((prev) =>
        prev.map((item) => (item.id === integration.id ? { ...item, status: "testing", message: "Testing..." } : item)),
      )

      // Run the test
      const result = await testIntegration(integration)

      // Update with result
      setTestResults((prev) => prev.map((item) => (item.id === integration.id ? result : item)))

      // Update progress
      setTestProgress(((i + 1) / testResults.length) * 100)
    }

    setIsRunningTests(false)
  }

  // Test single integration
  const testSingle = async (integrationId: string) => {
    const integration = testResults.find((item) => item.id === integrationId)
    if (!integration) return

    setTestResults((prev) =>
      prev.map((item) => (item.id === integrationId ? { ...item, status: "testing", message: "Testing..." } : item)),
    )

    const result = await testIntegration(integration)

    setTestResults((prev) => prev.map((item) => (item.id === integrationId ? result : item)))
  }

  const getStatusColor = (status: TestResult["status"]) => {
    switch (status) {
      case "success":
        return "text-green-400 bg-green-900/20 border-green-500"
      case "error":
        return "text-red-400 bg-red-900/20 border-red-500"
      case "warning":
        return "text-amber-400 bg-amber-900/20 border-amber-500"
      case "testing":
        return "text-blue-400 bg-blue-900/20 border-blue-500"
      default:
        return "text-gray-400 bg-gray-900/20 border-gray-500"
    }
  }

  const getStatusIcon = (status: TestResult["status"]) => {
    switch (status) {
      case "success":
        return <CheckCircle className="h-4 w-4" />
      case "error":
        return <XCircle className="h-4 w-4" />
      case "warning":
        return <Clock className="h-4 w-4" />
      case "testing":
        return <RefreshCw className="h-4 w-4 animate-spin" />
      default:
        return <Clock className="h-4 w-4" />
    }
  }

  const successCount = testResults.filter((r) => r.status === "success").length
  const errorCount = testResults.filter((r) => r.status === "error").length
  const warningCount = testResults.filter((r) => r.status === "warning").length

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card className="bg-dark-50 border-dark-300">
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Integration Testing Dashboard</span>
            <div className="flex gap-2">
              <Button
                onClick={runAllTests}
                disabled={isRunningTests}
                className="bg-cyan-900/20 text-cyan-400 border-cyan-500 hover:bg-cyan-900/30"
              >
                {isRunningTests ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Testing...
                  </>
                ) : (
                  "Run All Tests"
                )}
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isRunningTests && (
            <div className="mb-4">
              <div className="flex justify-between text-sm mb-2">
                <span>Testing Progress</span>
                <span>{Math.round(testProgress)}%</span>
              </div>
              <Progress value={testProgress} className="h-2" />
            </div>
          )}

          <div className="grid grid-cols-4 gap-4 text-center">
            <div className="bg-green-900/20 border border-green-500 rounded p-3">
              <div className="text-2xl font-bold text-green-400">{successCount}</div>
              <div className="text-sm text-green-300">Successful</div>
            </div>
            <div className="bg-red-900/20 border border-red-500 rounded p-3">
              <div className="text-2xl font-bold text-red-400">{errorCount}</div>
              <div className="text-sm text-red-300">Failed</div>
            </div>
            <div className="bg-amber-900/20 border border-amber-500 rounded p-3">
              <div className="text-2xl font-bold text-amber-400">{warningCount}</div>
              <div className="text-sm text-amber-300">Warnings</div>
            </div>
            <div className="bg-gray-900/20 border border-gray-500 rounded p-3">
              <div className="text-2xl font-bold text-gray-400">{testResults.length}</div>
              <div className="text-sm text-gray-300">Total</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Test Results */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {testResults.map((result) => (
          <Card key={result.id} className="bg-dark-50 border-dark-300">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  {result.icon}
                  <span className="font-medium">{result.name}</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => testSingle(result.id)}
                  disabled={result.status === "testing"}
                  className="h-6 px-2 text-xs"
                >
                  Test
                </Button>
              </div>

              <div className="space-y-2">
                <Badge className={cn("w-full justify-center", getStatusColor(result.status))}>
                  {getStatusIcon(result.status)}
                  <span className="ml-2">{result.status.toUpperCase()}</span>
                </Badge>

                <div className="text-sm text-gray-300">{result.category}</div>
                <div className="text-xs text-gray-400">{result.message}</div>

                {result.responseTime && <div className="text-xs text-gray-500">Response: {result.responseTime}ms</div>}

                {result.lastTested && (
                  <div className="text-xs text-gray-500">Last tested: {result.lastTested.toLocaleTimeString()}</div>
                )}

                {result.endpoint && <div className="text-xs text-gray-500 truncate">Endpoint: {result.endpoint}</div>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
