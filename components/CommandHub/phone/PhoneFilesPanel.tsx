"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowUp, Download, File, Folder, FolderOpen, Link2, RefreshCw, Upload } from "lucide-react"
import { TechPanel, TechPanelSection } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { TypographyMono, TypographySmall } from "@/components/ui/typography"
import { adbHeaders, describeAdbFailure, readJsonSafe } from "@/lib/phonesuite/adb-client"
import { formatBytes, joinDevicePath, parentDevicePath, type DeviceFileEntry } from "@/lib/phonesuite/device-files"

/**
 * Files tab — real on-device browsing (`ls -la` via /api/adb/files), download one file
 * (/api/adb/pull) and upload into the current directory (/api/adb/push).
 */
export function PhoneFilesPanel({ deviceId, token }: { deviceId: string; token: string }) {
  const [path, setPath] = useState("/sdcard")
  const [pathInput, setPathInput] = useState("/sdcard")
  const [entries, setEntries] = useState<DeviceFileEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const list = useCallback(
    async (dir: string) => {
      setLoading(true)
      setError(null)
      try {
        const qs = new URLSearchParams({ deviceId, path: dir })
        const res = await fetch(`/api/adb/files?${qs}`, { headers: adbHeaders(token) })
        const body = await readJsonSafe(res)
        if (!res.ok || !body?.ok) {
          setEntries([])
          setError(describeAdbFailure(res.status, body as never))
          return
        }
        setEntries((body.entries as DeviceFileEntry[]) || [])
        setPath(dir)
        setPathInput(dir)
        setLoadedAt(new Date().toLocaleTimeString())
      } catch (e) {
        setError(e instanceof Error ? e.message : "listing failed")
      } finally {
        setLoading(false)
      }
    },
    [deviceId, token],
  )

  useEffect(() => {
    void list("/sdcard")
    // re-list when the device or token changes
  }, [list])

  const pull = async (entry: DeviceFileEntry) => {
    setBusy(entry.name)
    setError(null)
    try {
      const res = await fetch("/api/adb/pull", {
        method: "POST",
        headers: adbHeaders(token, true),
        body: JSON.stringify({ deviceId, remotePath: joinDevicePath(path, entry.name) }),
      })
      if (!res.ok) {
        setError(describeAdbFailure(res.status, (await readJsonSafe(res)) as never))
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = entry.name
      a.click()
      URL.revokeObjectURL(url)
      setNotice(`Pulled ${entry.name} (${formatBytes(blob.size)})`)
    } catch (e) {
      setError(e instanceof Error ? e.message : "pull failed")
    } finally {
      setBusy(null)
    }
  }

  const push = async (file: File) => {
    setBusy(`upload:${file.name}`)
    setError(null)
    try {
      const form = new FormData()
      form.set("deviceId", deviceId)
      form.set("remoteDir", path)
      form.set("file", file)
      const res = await fetch("/api/adb/push", { method: "POST", headers: adbHeaders(token), body: form })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setError(describeAdbFailure(res.status, body as never))
        return
      }
      setNotice(`Pushed ${file.name} → ${String(body.remotePath)}`)
      await list(path)
    } catch (e) {
      setError(e instanceof Error ? e.message : "push failed")
    } finally {
      setBusy(null)
      if (fileInput.current) fileInput.current.value = ""
    }
  }

  return (
    <TechPanel title="DEVICE FILES" cornerAccent borderAccent icon={<FolderOpen size={16} />} className="bg-black/90 border-gray-800">
      <TechPanelSection>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <TechButton size="sm" cornerAccent icon={<ArrowUp size={14} />} disabled={loading || path === "/"} onClick={() => void list(parentDevicePath(path))} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              UP
            </TechButton>
            <Input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void list(pathInput.trim() || "/sdcard")}
              className="flex-1 min-w-[12rem] bg-gray-900 border-gray-700 text-gray-100 font-mono text-sm"
              aria-label="Device path"
            />
            <TechButton size="sm" cornerAccent icon={<RefreshCw size={14} className={loading ? "animate-spin" : ""} />} disabled={loading} onClick={() => void list(pathInput.trim() || "/sdcard")} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              LIST
            </TechButton>
            <input ref={fileInput} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && void push(e.target.files[0])} />
            <TechButton size="sm" cornerAccent icon={<Upload size={14} />} disabled={!!busy} onClick={() => fileInput.current?.click()} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              {busy?.startsWith("upload:") ? "PUSHING…" : "PUSH HERE"}
            </TechButton>
          </div>

          {error && <TypographySmall className="text-red-400 font-mono">{error}</TypographySmall>}
          {notice && !error && <TypographySmall className="text-green-400 font-mono">{notice}</TypographySmall>}

          <ScrollArea className="h-80 bg-gray-900 border border-gray-800 rounded">
            {entries.length === 0 ? (
              <div className="text-gray-500 text-center py-10 font-mono text-xs">
                {loading ? "Listing…" : error ? "No listing — see message above." : "Directory is empty."}
              </div>
            ) : (
              <table className="w-full text-xs font-mono">
                <thead className="text-gray-500 sticky top-0 bg-gray-900">
                  <tr>
                    <th className="text-left px-3 py-2">Name</th>
                    <th className="text-right px-3 py-2">Size</th>
                    <th className="text-left px-3 py-2">Modified</th>
                    <th className="text-left px-3 py-2">Perms</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.name} className="border-t border-gray-800 hover:bg-gray-800/50">
                      <td className="px-3 py-1.5 text-gray-200">
                        {e.type === "dir" ? (
                          <button type="button" className="flex items-center gap-2 text-blue-300 hover:underline" onClick={() => void list(joinDevicePath(path, e.name))}>
                            <Folder size={12} /> {e.name}
                          </button>
                        ) : (
                          <span className="flex items-center gap-2">
                            {e.type === "link" ? <Link2 size={12} /> : <File size={12} />} {e.name}
                            {e.linkTarget && <span className="text-gray-500">→ {e.linkTarget}</span>}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right text-gray-400">{e.type === "dir" ? "—" : formatBytes(e.size)}</td>
                      <td className="px-3 py-1.5 text-gray-400">{e.modified}</td>
                      <td className="px-3 py-1.5 text-gray-500">{e.permissions}</td>
                      <td className="px-3 py-1.5 text-right">
                        {e.type === "file" && (
                          <button type="button" className="text-gray-300 hover:text-green-400 disabled:opacity-40" disabled={!!busy} onClick={() => void pull(e)} title="Pull to this browser">
                            <Download size={12} className={busy === e.name ? "animate-pulse" : ""} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </ScrollArea>
          <TypographyMono className="text-[10px] text-gray-600">
            {path} · {entries.length} entries{loadedAt ? ` · listed ${loadedAt}` : ""} · source: adb shell ls -la
          </TypographyMono>
        </div>
      </TechPanelSection>
    </TechPanel>
  )
}
