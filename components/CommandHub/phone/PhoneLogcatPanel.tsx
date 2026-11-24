"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Activity, Pause, Play, RefreshCw, Trash2 } from "lucide-react"
import { TechPanel, TechPanelSection } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { TypographyMono, TypographySmall } from "@/components/ui/typography"
import { cn } from "@/lib/utils"
import { adbHeaders, describeAdbFailure, readJsonSafe } from "@/lib/phonesuite/adb-client"
import { filterLogLines, logLevelOf } from "@/lib/phonesuite/device-files"

const LEVEL_CLASS: Record<string, string> = {
  V: "text-gray-500",
  D: "text-gray-300",
  I: "text-green-300",
  W: "text-yellow-300",
  E: "text-red-400",
  F: "text-red-500 font-bold",
}

/**
 * Logcat tab — bounded `logcat -d` snapshots from /api/adb/logcat (tag/priority filtered on
 * the device, text search in the browser), optional auto-refresh, and `logcat -c` clear.
 */
export function PhoneLogcatPanel({
  deviceId,
  token,
  lines,
  onLines,
  running,
  onRunningChange,
}: {
  deviceId: string
  token: string
  lines: string[]
  onLines: (lines: string[]) => void
  running: boolean
  onRunningChange: (running: boolean) => void
}) {
  const [tag, setTag] = useState("")
  const [priority, setPriority] = useState("")
  const [search, setSearch] = useState("")
  const [count, setCount] = useState(300)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchLogcat = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ deviceId, lines: String(count) })
      if (tag.trim()) qs.set("tag", tag.trim())
      if (priority) qs.set("priority", priority)
      const res = await fetch(`/api/adb/logcat?${qs}`, { headers: adbHeaders(token) })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setError(describeAdbFailure(res.status, body as never))
        onRunningChange(false)
        return
      }
      setError(null)
      onLines((body.lines as string[]) || [])
      setFetchedAt(new Date().toLocaleTimeString())
    } catch (e) {
      setError(e instanceof Error ? e.message : "logcat failed")
      onRunningChange(false)
    } finally {
      setLoading(false)
    }
  }, [deviceId, token, count, tag, priority, onLines, onRunningChange])

  const clear = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/adb/logcat", { method: "DELETE", headers: adbHeaders(token, true), body: JSON.stringify({ deviceId }) })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setError(describeAdbFailure(res.status, body as never))
        return
      }
      onLines([])
      setError(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    if (running) {
      void fetchLogcat()
      timer.current = setInterval(() => void fetchLogcat(), 3000)
    }
    return () => {
      if (timer.current) clearInterval(timer.current)
    }
  }, [running, fetchLogcat])

  const shown = filterLogLines(lines, search)

  return (
    <TechPanel title="LOGCAT" cornerAccent borderAccent icon={<Activity size={16} />} className="bg-black/90 border-gray-800">
      <TechPanelSection>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Tag (e.g. ActivityManager)" className="w-48 bg-gray-900 border-gray-700 text-gray-100 font-mono text-xs" aria-label="Logcat tag" />
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-9 bg-gray-900 border border-gray-700 text-gray-100 font-mono text-xs rounded-sm px-2" aria-label="Minimum priority">
              <option value="">All levels</option>
              <option value="D">Debug+</option>
              <option value="I">Info+</option>
              <option value="W">Warn+</option>
              <option value="E">Error+</option>
              <option value="F">Fatal</option>
            </select>
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="h-9 bg-gray-900 border border-gray-700 text-gray-100 font-mono text-xs rounded-sm px-2" aria-label="Line count">
              {[100, 300, 1000, 2000].map((n) => (
                <option key={n} value={n}>
                  last {n}
                </option>
              ))}
            </select>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search fetched lines" className="flex-1 min-w-[10rem] bg-gray-900 border-gray-700 text-gray-100 font-mono text-xs" aria-label="Search" />
            <TechButton size="sm" cornerAccent icon={<RefreshCw size={14} className={loading ? "animate-spin" : ""} />} disabled={loading} onClick={() => void fetchLogcat()} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              FETCH
            </TechButton>
            <TechButton size="sm" cornerAccent icon={running ? <Pause size={14} /> : <Play size={14} />} onClick={() => onRunningChange(!running)} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              {running ? "STOP AUTO" : "AUTO 3s"}
            </TechButton>
            <TechButton size="sm" cornerAccent variant="danger" icon={<Trash2 size={14} />} disabled={loading} onClick={() => void clear()}>
              CLEAR
            </TechButton>
          </div>
          {error && <TypographySmall className="text-red-400 font-mono">{error}</TypographySmall>}
          <ScrollArea className="h-96 bg-gray-950 border border-gray-800 rounded p-2">
            {shown.length === 0 ? (
              <div className="text-gray-500 text-center py-10 font-mono text-xs">{lines.length === 0 ? "No logcat fetched yet." : "No lines match the search."}</div>
            ) : (
              <pre className="font-mono text-[11px] leading-4 whitespace-pre-wrap break-all">
                {shown.map((l, i) => (
                  <div key={i} className={cn(LEVEL_CLASS[logLevelOf(l) || ""] || "text-gray-300")}>
                    {l}
                  </div>
                ))}
              </pre>
            )}
          </ScrollArea>
          <TypographyMono className="text-[10px] text-gray-600">
            {shown.length}/{lines.length} lines{fetchedAt ? ` · fetched ${fetchedAt}` : ""} · source: adb logcat -d -v time
          </TypographyMono>
        </div>
      </TechPanelSection>
    </TechPanel>
  )
}
