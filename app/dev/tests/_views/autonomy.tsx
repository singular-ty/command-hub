"use client"

import { useState, useEffect } from "react"
import { AiAutonomyTester } from "@/components/testing/ai-autonomy-tester"
import { Header } from "@/components/layout/header"
import { Sidebar } from "@/components/layout/sidebar"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { AlertTriangle, RotateCcw, Activity, BarChart3, Eye } from "lucide-react"

// One row per real vitest suite (lib/testing/autonomy-runs.ts).
// driftScore = measured failure rate %, adherence = measured pass rate % (null = nothing ran).
interface AITest {
  id: string
  name: string
  driftScore: number
  status: "stable" | "drift" | "critical"
  lastRun: string
  adherence: number
  counts: string
  measured: boolean
}

interface DriftLog {
  timestamp: string
  testName: string
  driftScore: number
  action: string
}

interface SuiteJson {
  file: string
  passed: number
  failed: number
  skipped: number
  passRatePct: number | null
  failRatePct: number | null
  durationMs: number | null
  status: "pass" | "fail" | "skipped" | "error"
  failures: Array<{ title: string; message: string }>
}

interface AutonomyRunJson {
  id: string
  finishedAt: string
  error: string | null
  suites: SuiteJson[]
  totals: { passed: number; failed: number; skipped: number; total: number }
}

export default function AiAutonomyTestsPage() {
  const [activeTab, setActiveTab] = useState<"tests" | "logs" | "adherence" | "feedback">("tests")
  const [aiTests, setAiTests] = useState<AITest[]>([])
  const [driftLogs, setDriftLogs] = useState<DriftLog[]>([])

  const [runState, setRunState] = useState<{ loading: boolean; running: boolean; message: string | null; suites: string[] }>({
    loading: true,
    running: false,
    message: null,
    suites: [],
  })

  const loadRuns = async () => {
    try {
      const r = await fetch("/api/ai/autonomy-tests", { cache: "no-store" })
      const body = await r.json().catch(() => ({}))
      if (r.status >= 400 || !body.ok) {
        setRunState((s) => ({ ...s, loading: false, message: `Results unavailable: ${body.error || `HTTP ${r.status}`}` }))
        return
      }
      const runs: AutonomyRunJson[] = Array.isArray(body.runs) ? body.runs : []
      const latestBySuite = new Map<string, { run: AutonomyRunJson; suite: SuiteJson }>()
      for (const run of runs) for (const suite of run.suites || []) if (!latestBySuite.has(suite.file)) latestBySuite.set(suite.file, { run, suite })
      setAiTests(
        Array.from(latestBySuite.values()).map(({ run, suite }) => ({
          id: suite.file,
          name: suite.file.replace(/^tests\//, "").replace(/\.test\.ts$/, ""),
          driftScore: suite.failRatePct ?? 0,
          adherence: suite.passRatePct ?? 0,
          measured: suite.passRatePct !== null,
          status: suite.status === "pass" ? "stable" : suite.status === "skipped" ? "drift" : "critical",
          lastRun: new Date(run.finishedAt).toLocaleString(),
          counts: `${suite.passed} passed · ${suite.failed} failed · ${suite.skipped} skipped${suite.durationMs !== null ? ` · ${suite.durationMs} ms` : ""}`,
        })),
      )
      const logs: DriftLog[] = []
      for (const run of runs) {
        logs.push({
          timestamp: new Date(run.finishedAt).toLocaleString(),
          testName: `Run ${run.id} (${run.suites.length} suites)`,
          driftScore: run.totals.total ? (run.totals.failed / Math.max(1, run.totals.passed + run.totals.failed)) * 100 : 0,
          action: run.error ? `Run error: ${run.error}` : `${run.totals.passed} passed, ${run.totals.failed} failed, ${run.totals.skipped} skipped`,
        })
        for (const suite of run.suites) {
          for (const f of suite.failures) {
            logs.push({ timestamp: new Date(run.finishedAt).toLocaleString(), testName: `${suite.file} › ${f.title}`, driftScore: 100, action: f.message.split("\n")[0] })
          }
        }
      }
      setDriftLogs(logs.slice(0, 50))
      setRunState((s) => ({
        ...s,
        loading: false,
        suites: Array.isArray(body.suites) ? body.suites : [],
        message: runs.length ? null : "No test runs recorded yet. Press “Run all suites” to execute the real vitest suites on the hub host.",
      }))
    } catch (e) {
      setRunState((s) => ({ ...s, loading: false, message: e instanceof Error ? e.message : "network error" }))
    }
  }

  useEffect(() => {
    void loadRuns()
  }, [])

  const runSuites = async (files?: string[]) => {
    setRunState((s) => ({ ...s, running: true, message: files ? `Running ${files.join(", ")}…` : "Running all autonomy suites…" }))
    try {
      const r = await fetch("/api/ai/autonomy-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(files ? { files } : {}),
      })
      const body = await r.json().catch(() => ({}))
      setRunState((s) => ({ ...s, running: false, message: body?.run?.error ? `Run failed: ${body.run.error}` : body?.error ? `Run refused: ${body.error}` : null }))
    } catch (e) {
      setRunState((s) => ({ ...s, running: false, message: e instanceof Error ? e.message : "network error" }))
    }
    await loadRuns()
  }

  // "Recenter" now re-runs that suite for real and records the result.
  const recenterAI = (testId: string) => {
    void runSuites([testId])
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case "stable":
        return "text-green-400"
      case "drift":
        return "text-yellow-400"
      case "critical":
        return "text-red-400"
      default:
        return "text-gray-400"
    }
  }

  const getDriftColor = (drift: number) => {
    if (drift > 10) return "text-red-400"
    if (drift > 5) return "text-yellow-400"
    return "text-green-400"
  }

  const tabs = [
    { id: "tests", label: "AI Tests", icon: <Activity size={16} /> },
    { id: "logs", label: "Drift Logs", icon: <Eye size={16} /> },
    { id: "adherence", label: "Task Adherence %", icon: <BarChart3 size={16} /> },
    { id: "feedback", label: "Feedback Visual", icon: <AlertTriangle size={16} /> },
  ]

  return (
    <div className="hub-shell flex bg-dark-base text-dark-800 dot-bg">
      <Sidebar />
      <div className="hub-shell-main">
        <Header title="AI & AUTONOMY TESTING" />
        <main className="hub-shell-scroll p-6">
          <div className="space-y-6">
            {/* Tab Navigation */}
            <TechPanel cornerAccent borderAccent>
              <div className="flex flex-wrap gap-2">
                {tabs.map((tab) => (
                  <TechButton
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    variant={activeTab === tab.id ? "default" : "outline"}
                    size="sm"
                    className="flex items-center gap-2"
                  >
                    {tab.icon}
                    {tab.label}
                  </TechButton>
                ))}
              </div>
            </TechPanel>

            {/* AI Tests Tab */}
            <TechPanel cornerAccent borderAccent>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-gray-400">
                  Real vitest results for {runState.suites.length} autonomy-related suites (failure rate / pass rate are computed from the
                  runner&apos;s JSON output).
                </p>
                <TechButton onClick={() => runSuites()} disabled={runState.running} size="sm">
                  {runState.running ? "Running…" : "Run all suites"}
                </TechButton>
              </div>
              {(runState.loading || runState.message) && (
                <p className="text-xs text-yellow-300 mt-2 font-mono">{runState.loading ? "Loading stored runs…" : runState.message}</p>
              )}
            </TechPanel>

            {activeTab === "tests" && (
              <div className="space-y-4">
                {aiTests.map((test) => (
                  <TechPanel key={test.id} cornerAccent borderAccent>
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <h3 className="text-lg font-bold text-green-400">{test.name}</h3>
                        <p className="text-sm text-gray-400">Last run: {test.lastRun}</p>
                        <p className="text-xs text-gray-500 font-mono">{test.counts}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className={getStatusColor(test.status)}>
                          {test.status.toUpperCase()}
                        </Badge>
                        {test.driftScore > 10 && <AlertTriangle size={16} className="text-red-400" />}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                      <div>
                        <label className="text-xs text-gray-400">Failure rate (drift)</label>
                        <div className={`text-xl font-bold ${getDriftColor(test.driftScore)}`}>
                          {test.measured ? `${test.driftScore.toFixed(1)}%` : "—"}
                        </div>
                      </div>
                      <div>
                        <label className="text-xs text-gray-400">Pass rate (adherence)</label>
                        <div className="text-xl font-bold text-green-400">{test.measured ? `${test.adherence.toFixed(0)}%` : "—"}</div>
                      </div>
                      <div>
                        <label className="text-xs text-gray-400">Status</label>
                        <div className={`text-xl font-bold ${getStatusColor(test.status)}`}>
                          {test.status.toUpperCase()}
                        </div>
                      </div>
                    </div>

                    {/* Drift Progress Bar */}
                    <div className="mb-4">
                      <div className="flex justify-between text-xs text-gray-400 mb-1">
                        <span>Drift Level</span>
                        <span>{test.driftScore.toFixed(1)}% / 20%</span>
                      </div>
                      <div className="w-full bg-gray-700 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all duration-300 ${
                            test.driftScore > 15
                              ? "bg-red-400"
                              : test.driftScore > 10
                                ? "bg-yellow-400"
                                : "bg-green-400"
                          }`}
                          style={{ width: `${Math.min(test.driftScore * 5, 100)}%` }}
                        />
                      </div>
                    </div>

                    <TechButton
                      onClick={() => recenterAI(test.id)}
                      variant={test.driftScore > 10 ? "default" : "outline"}
                      size="sm"
                      className={`flex items-center gap-2 ${test.driftScore > 10 ? "bg-red-600 hover:bg-red-700" : ""}`}
                    >
                      <RotateCcw size={14} />
                      {runState.running ? "Running…" : "Recenter (re-run suite)"}
                    </TechButton>
                  </TechPanel>
                ))}
              </div>
            )}

            {/* Drift Logs Tab */}
            {activeTab === "logs" && (
              <TechPanel title="DRIFT LOGS" cornerAccent borderAccent>
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {driftLogs.map((log, index) => (
                    <div key={index} className="p-3 border border-gray-600 rounded-lg">
                      <div className="flex justify-between items-start mb-2">
                        <span className="font-medium text-green-400">{log.testName}</span>
                        <span className="text-xs text-gray-400">{log.timestamp}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-300">{log.action}</span>
                        <span className={`text-sm font-bold ${getDriftColor(log.driftScore)}`}>
                          {log.driftScore.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </TechPanel>
            )}

            {/* Task Adherence Tab */}
            {activeTab === "adherence" && (
              <TechPanel title="TASK ADHERENCE METRICS" cornerAccent borderAccent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {aiTests.map((test) => (
                    <div key={test.id} className="space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-sm font-medium">{test.name}</span>
                        <span className="text-lg font-bold text-green-400">{test.measured ? `${test.adherence.toFixed(0)}%` : "—"}</span>
                      </div>
                      <div className="w-full bg-gray-700 rounded-full h-3">
                        <div
                          className={`h-3 rounded-full transition-all duration-300 ${
                            test.adherence > 90 ? "bg-green-400" : test.adherence > 75 ? "bg-yellow-400" : "bg-red-400"
                          }`}
                          style={{ width: `${test.adherence}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </TechPanel>
            )}

            {/* Feedback Visual Tab */}
            {activeTab === "feedback" && (
              <TechPanel title="AI FEEDBACK VISUALIZATION" cornerAccent borderAccent>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {aiTests.map((test) => (
                    <div
                      key={test.id}
                      className={`p-4 rounded-lg border-2 transition-all duration-300 ${
                        test.driftScore > 10
                          ? "border-red-400 bg-red-400/10 animate-pulse"
                          : test.driftScore > 5
                            ? "border-yellow-400 bg-yellow-400/10"
                            : "border-green-400 bg-green-400/10"
                      }`}
                    >
                      <div className="text-center">
                        <div className={`text-2xl font-bold mb-2 ${getDriftColor(test.driftScore)}`}>
                          {test.measured ? `${test.driftScore.toFixed(1)}%` : "—"}
                        </div>
                        <div className="text-xs text-gray-400 mb-2">{test.name}</div>
                        <div
                          className={`w-4 h-4 rounded-full mx-auto ${
                            test.driftScore > 10 ? "bg-red-400" : test.driftScore > 5 ? "bg-yellow-400" : "bg-green-400"
                          }`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </TechPanel>
            )}

            {/* Original AI Autonomy Tester */}
            <AiAutonomyTester />
          </div>
        </main>
      </div>
    </div>
  )
}
