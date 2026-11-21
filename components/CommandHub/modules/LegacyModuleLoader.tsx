"use client"

import { useCallback, useEffect, useState } from "react"
import { TechPanel } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Folder, Download, Upload, RefreshCw, CheckCircle, AlertTriangle, XCircle } from "lucide-react"

interface LegacyModule {
  id: string
  name: string
  version: string
  description: string
  path: string
  status: "available" | "mounted" | "loading" | "error"
  dependencies: string[]
  lastModified: Date
  size: string
  type: "component" | "service" | "integration" | "tool"
  author: string
  compatibility: string[]
  routes?: string[]
}

export default function LegacyModuleLoader() {
  // Real inventory: GET /api/modules/legacy scans components/CommandHub/legacy (lib/modules/legacy-scan.ts)
  const [modules, setModules] = useState<LegacyModule[]>([])
  const [selectedModule, setSelectedModule] = useState<LegacyModule | null>(null)
  const [isScanning, setIsScanning] = useState(false)
  const [filterType, setFilterType] = useState<string>("all")
  const [filterStatus, setFilterStatus] = useState<string>("all")
  const [scanError, setScanError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const fetchModules = useCallback(async (): Promise<LegacyModule[] | null> => {
    try {
      const r = await fetch("/api/modules/legacy", { cache: "no-store" })
      const body = await r.json().catch(() => ({}))
      if (r.status >= 400 || !body.ok) {
        setScanError(body.error || `HTTP ${r.status}`)
        return null
      }
      setScanError(null)
      return (body.modules as Array<Omit<LegacyModule, "lastModified"> & { lastModified: string }>).map((m) => ({
        ...m,
        lastModified: new Date(m.lastModified),
      }))
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "network error")
      return null
    }
  }, [])

  const scanLegacyModules = useCallback(async () => {
    setIsScanning(true)
    const list = await fetchModules()
    if (list) {
      setModules(list)
      setSelectedModule((sel) => (sel ? list.find((m) => m.id === sel.id) || null : null))
    }
    setIsScanning(false)
  }, [fetchModules])

  useEffect(() => {
    void scanLegacyModules()
  }, [scanLegacyModules])

  // "Mounted" means an app/ route imports the module. Mount re-checks that on disk; it
  // cannot wire a route by itself, so it says what is needed instead of faking the state.
  const mountModule = async (moduleId: string) => {
    setModules((prev) => prev.map((m) => (m.id === moduleId ? { ...m, status: "loading" as const } : m)))
    const list = await fetchModules()
    if (!list) {
      setModules((prev) => prev.map((m) => (m.id === moduleId ? { ...m, status: "error" as const } : m)))
      return
    }
    setModules(list)
    const m = list.find((x) => x.id === moduleId)
    if (m && m.status !== "mounted") {
      setNotice(`${m.name} is not imported by any app/ route. To mount it, add a page under app/ that imports ${m.path}.`)
    } else setNotice(null)
  }

  const unmountModule = (moduleId: string) => {
    const m = modules.find((x) => x.id === moduleId)
    setNotice(
      m
        ? `${m.name} is mounted by ${(m.routes || []).join(", ") || "an app route"}. Unmounting means removing that import; nothing was changed.`
        : null,
    )
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "mounted":
        return <CheckCircle className="w-4 h-4 text-green-400" />
      case "loading":
        return <RefreshCw className="w-4 h-4 text-blue-400 animate-spin" />
      case "error":
        return <XCircle className="w-4 h-4 text-red-400" />
      default:
        return <AlertTriangle className="w-4 h-4 text-yellow-400" />
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case "mounted":
        return "text-green-400 border-green-400/50"
      case "loading":
        return "text-blue-400 border-blue-400/50"
      case "error":
        return "text-red-400 border-red-400/50"
      default:
        return "text-yellow-400 border-yellow-400/50"
    }
  }

  const filteredModules = modules.filter((module) => {
    const typeMatch = filterType === "all" || module.type === filterType
    const statusMatch = filterStatus === "all" || module.status === filterStatus
    return typeMatch && statusMatch
  })

  const mountedCount = modules.filter((m) => m.status === "mounted").length
  const availableCount = modules.filter((m) => m.status === "available").length
  const errorCount = modules.filter((m) => m.status === "error").length

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Module List */}
      <div className="lg:col-span-2">
        <TechPanel
          title="LEGACY MODULE ARCHIVE"
          subtitle="COMMANDHUB MODULE LOADER"
          cornerAccent={true}
          borderAccent={true}
        >
          <div className="space-y-4">
            {/* Controls */}
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <TechButton
                  size="sm"
                  onClick={scanLegacyModules}
                  disabled={isScanning}
                  className="bg-dark-600 hover:bg-dark-500 text-black font-mono text-xs"
                >
                  {isScanning ? (
                    <RefreshCw className="w-3 h-3 mr-1 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3 mr-1" />
                  )}
                  {isScanning ? "SCANNING..." : "SCAN"}
                </TechButton>

                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="bg-dark-200 border border-dark-400/50 rounded px-2 py-1 text-xs font-mono text-dark-600"
                >
                  <option value="all">All Types</option>
                  <option value="component">Components</option>
                  <option value="service">Services</option>
                  <option value="integration">Integrations</option>
                  <option value="tool">Tools</option>
                </select>

                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="bg-dark-200 border border-dark-400/50 rounded px-2 py-1 text-xs font-mono text-dark-600"
                >
                  <option value="all">All Status</option>
                  <option value="available">Available</option>
                  <option value="mounted">Mounted</option>
                  <option value="error">Error</option>
                </select>
              </div>

              <div className="flex items-center space-x-4 text-xs font-mono text-dark-500">
                <span>Mounted: {mountedCount}</span>
                <span>Available: {availableCount}</span>
                <span>Errors: {errorCount}</span>
              </div>
            </div>

            {scanError && <div className="text-xs font-mono text-red-400">Scan failed: {scanError}</div>}
            {notice && <div className="text-xs font-mono text-yellow-500">{notice}</div>}
            {!scanError && !isScanning && modules.length === 0 && (
              <div className="text-xs font-mono text-dark-500">No legacy modules found in components/CommandHub/legacy.</div>
            )}

            {/* Module Grid */}
            <ScrollArea className="h-[500px]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredModules.map((module) => (
                  <div
                    key={module.id}
                    className={`p-3 border rounded cursor-pointer transition-all duration-200 ${
                      selectedModule?.id === module.id
                        ? "border-blue-500/60 bg-blue-500/10"
                        : "border-dark-400/30 hover:border-dark-400/60"
                    }`}
                    onClick={() => setSelectedModule(module)}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex items-center space-x-2">
                        {getStatusIcon(module.status)}
                        <div>
                          <div className="font-mono text-sm font-bold text-dark-700">{module.name}</div>
                          <div className="font-mono text-xs text-dark-500">{/^\d/.test(module.version) ? `v${module.version}` : `version ${module.version}`}</div>
                        </div>
                      </div>
                      <Badge variant="outline" className={`text-xs ${getStatusColor(module.status)}`}>
                        {module.status.toUpperCase()}
                      </Badge>
                    </div>

                    <div className="text-xs text-dark-600 mb-2">{module.description}</div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Badge variant="outline" className="text-xs border-dark-400/30 text-dark-600">
                          {module.type}
                        </Badge>
                        <span className="text-xs text-dark-500">{module.size}</span>
                      </div>

                      {module.status === "available" && (
                        <TechButton
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            mountModule(module.id)
                          }}
                          className="bg-dark-600 hover:bg-dark-500 text-black font-mono text-xs"
                        >
                          MOUNT
                        </TechButton>
                      )}

                      {module.status === "mounted" && (
                        <TechButton
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation()
                            unmountModule(module.id)
                          }}
                          className="border-dark-400/50 text-dark-600 hover:bg-dark-200/10 font-mono text-xs"
                        >
                          UNMOUNT
                        </TechButton>
                      )}

                      {module.status === "loading" && (
                        <div className="flex items-center space-x-1 text-xs text-blue-400">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Loading...</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </TechPanel>
      </div>

      {/* Module Details */}
      <div>
        <TechPanel title="MODULE DETAILS" subtitle="CONFIGURATION & INFO" cornerAccent={true} borderAccent={true}>
          {selectedModule ? (
            <div className="space-y-4">
              <div>
                <div className="font-mono text-lg font-bold text-dark-700 mb-1">{selectedModule.name}</div>
                <div className="font-mono text-sm text-dark-500 mb-2">Version {selectedModule.version}</div>
                <div className="text-sm text-dark-600">{selectedModule.description}</div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-dark-500">STATUS</span>
                  <Badge variant="outline" className={`text-xs ${getStatusColor(selectedModule.status)}`}>
                    {selectedModule.status.toUpperCase()}
                  </Badge>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-dark-500">TYPE</span>
                  <span className="font-mono text-xs text-dark-700">{selectedModule.type.toUpperCase()}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-dark-500">SIZE</span>
                  <span className="font-mono text-xs text-dark-700">{selectedModule.size}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-dark-500">AUTHOR</span>
                  <span className="font-mono text-xs text-dark-700">{selectedModule.author}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-dark-500">MODIFIED</span>
                  <span className="font-mono text-xs text-dark-700">
                    {selectedModule.lastModified.toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-dark-400/30">
                <span className="font-mono text-xs text-dark-500 block mb-2">PATH</span>
                <div className="bg-dark-200/20 p-2 rounded border border-dark-400/30">
                  <code className="font-mono text-xs text-dark-600">{selectedModule.path}</code>
                </div>
              </div>

              <div className="pt-2 border-t border-dark-400/30">
                <span className="font-mono text-xs text-dark-500 block mb-2">DEPENDENCIES</span>
                <div className="flex flex-wrap gap-1">
                  {selectedModule.dependencies.map((dep) => (
                    <Badge key={dep} variant="outline" className="text-xs border-dark-400/30 text-dark-600">
                      {dep}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-dark-400/30">
                <span className="font-mono text-xs text-dark-500 block mb-2">COMPATIBILITY</span>
                <div className="flex flex-wrap gap-1">
                  {selectedModule.compatibility.map((version) => (
                    <Badge key={version} variant="outline" className="text-xs border-dark-400/30 text-dark-600">
                      {version}
                    </Badge>
                  ))}
                  {selectedModule.compatibility.length === 0 && (
                    <span className="font-mono text-xs text-dark-500">not declared in source</span>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-dark-400/30">
                <span className="font-mono text-xs text-dark-500 block mb-2">MOUNTED BY</span>
                <div className="font-mono text-xs text-dark-600">
                  {(selectedModule.routes || []).length ? (selectedModule.routes || []).join(", ") : "no app/ route imports this module"}
                </div>
              </div>

              <div className="pt-4 space-y-2">
                {selectedModule.status === "available" && (
                  <TechButton
                    onClick={() => mountModule(selectedModule.id)}
                    className="w-full bg-dark-600 hover:bg-dark-500 text-black font-mono text-sm"
                  >
                    <Upload className="w-4 h-4 mr-2" />
                    MOUNT MODULE
                  </TechButton>
                )}

                {selectedModule.status === "mounted" && (
                  <TechButton
                    variant="outline"
                    onClick={() => unmountModule(selectedModule.id)}
                    className="w-full border-dark-400/50 text-dark-600 hover:bg-dark-200/10 font-mono text-sm"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    UNMOUNT MODULE
                  </TechButton>
                )}

                <TechButton
                  variant="outline"
                  className="w-full border-dark-400/50 text-dark-600 hover:bg-dark-200/10 font-mono text-sm"
                >
                  <Folder className="w-4 h-4 mr-2" />
                  OPEN IN EXPLORER
                </TechButton>
              </div>
            </div>
          ) : (
            <div className="text-center py-8 text-dark-500">
              <Folder className="w-12 h-12 mx-auto mb-4" />
              <div className="font-mono text-sm">No module selected</div>
              <div className="text-xs">Click on a module to view details</div>
            </div>
          )}
        </TechPanel>
      </div>
    </div>
  )
}
