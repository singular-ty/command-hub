"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ExternalLink, Network, Package, Plus, Trash2, Upload } from "lucide-react"
import { TechPanel, TechPanelSection } from "@/components/ui/tech-panel"
import { TechButton } from "@/components/ui/tech-button"
import { Input } from "@/components/ui/input"
import { TypographyMono, TypographySmall } from "@/components/ui/typography"
import { adbHeaders, describeAdbFailure, readJsonSafe } from "@/lib/phonesuite/adb-client"

interface Forward {
  serial: string
  local: string
  remote: string
}

/**
 * Apps & Ports tab — APK install (/api/adb/install), host-loopback port forwards
 * (/api/adb/forward), and a jump to the Android Lab for AVD emulators + host scrcpy.
 */
export function PhoneAppsPortsPanel({ deviceId, token }: { deviceId: string; token: string }) {
  const apkInput = useRef<HTMLInputElement | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installMsg, setInstallMsg] = useState<string | null>(null)
  const [installErr, setInstallErr] = useState<string | null>(null)

  const [forwards, setForwards] = useState<Forward[]>([])
  const [local, setLocal] = useState("tcp:8080")
  const [remote, setRemote] = useState("tcp:8080")
  const [fwdErr, setFwdErr] = useState<string | null>(null)
  const [fwdBusy, setFwdBusy] = useState(false)

  const loadForwards = useCallback(async () => {
    try {
      const res = await fetch(`/api/adb/forward?${new URLSearchParams({ deviceId })}`, { headers: adbHeaders(token) })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setFwdErr(describeAdbFailure(res.status, body as never))
        setForwards([])
        return
      }
      setFwdErr(null)
      setForwards((body.forwards as Forward[]) || [])
    } catch (e) {
      setFwdErr(e instanceof Error ? e.message : "forward list failed")
    }
  }, [deviceId, token])

  useEffect(() => {
    void loadForwards()
  }, [loadForwards])

  const install = async (file: File) => {
    setInstalling(true)
    setInstallErr(null)
    setInstallMsg(null)
    try {
      const form = new FormData()
      form.set("deviceId", deviceId)
      form.set("apk", file)
      const res = await fetch("/api/adb/install", { method: "POST", headers: adbHeaders(token), body: form })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setInstallErr(describeAdbFailure(res.status, body as never))
        return
      }
      setInstallMsg(`Installed ${String(body.installed)} on ${deviceId}`)
    } catch (e) {
      setInstallErr(e instanceof Error ? e.message : "install failed")
    } finally {
      setInstalling(false)
      if (apkInput.current) apkInput.current.value = ""
    }
  }

  const mutateForward = async (method: "POST" | "DELETE", payload: Record<string, string>) => {
    setFwdBusy(true)
    try {
      const res = await fetch("/api/adb/forward", { method, headers: adbHeaders(token, true), body: JSON.stringify({ deviceId, ...payload }) })
      const body = await readJsonSafe(res)
      if (!res.ok || !body?.ok) {
        setFwdErr(describeAdbFailure(res.status, body as never))
        return
      }
      setFwdErr(null)
      setForwards((body.forwards as Forward[]) || [])
    } finally {
      setFwdBusy(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <TechPanel title="APK INSTALL" cornerAccent borderAccent icon={<Package size={16} />} className="bg-black/90 border-gray-800">
        <TechPanelSection>
          <div className="space-y-3">
            <TypographySmall className="text-gray-400">
              Installs an APK you own onto this device with <code>adb install -r</code>. The file must be a real APK (zip header checked), max 300 MB.
            </TypographySmall>
            <input ref={apkInput} type="file" accept=".apk,application/vnd.android.package-archive" className="hidden" onChange={(e) => e.target.files?.[0] && void install(e.target.files[0])} />
            <TechButton cornerAccent icon={<Upload size={14} />} disabled={installing} onClick={() => apkInput.current?.click()} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
              {installing ? "INSTALLING…" : "CHOOSE APK & INSTALL"}
            </TechButton>
            {installErr && <TypographySmall className="text-red-400 font-mono">{installErr}</TypographySmall>}
            {installMsg && <TypographySmall className="text-green-400 font-mono">{installMsg}</TypographySmall>}
          </div>
        </TechPanelSection>
      </TechPanel>

      <TechPanel title="PORT FORWARDS" cornerAccent borderAccent icon={<Network size={16} />} className="bg-black/90 border-gray-800">
        <TechPanelSection>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <Input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="tcp:8080" className="w-36 bg-gray-900 border-gray-700 text-gray-100 font-mono text-xs" aria-label="Local spec" />
              <TypographyMono className="text-gray-500">→</TypographyMono>
              <Input value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="tcp:8080" className="w-44 bg-gray-900 border-gray-700 text-gray-100 font-mono text-xs" aria-label="Remote spec" />
              <TechButton size="sm" cornerAccent icon={<Plus size={14} />} disabled={fwdBusy} onClick={() => void mutateForward("POST", { local, remote })} className="bg-gray-900 hover:bg-gray-800 border-gray-700">
                FORWARD
              </TechButton>
            </div>
            {fwdErr && <TypographySmall className="text-red-400 font-mono">{fwdErr}</TypographySmall>}
            {forwards.length === 0 ? (
              <TypographySmall className="text-gray-500">No active forwards for this device.</TypographySmall>
            ) : (
              <ul className="space-y-1 font-mono text-xs">
                {forwards.map((f) => (
                  <li key={`${f.local}-${f.remote}`} className="flex items-center justify-between bg-gray-900/60 border border-gray-800 rounded px-2 py-1">
                    <span className="text-gray-200">
                      127.0.0.1 {f.local} → device {f.remote}
                    </span>
                    <button type="button" className="text-gray-400 hover:text-red-400" disabled={fwdBusy} onClick={() => void mutateForward("DELETE", { local: f.local })} title="Remove forward">
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <TypographyMono className="text-[10px] text-gray-600">source: adb forward --list · local ports ≥ 1024 only</TypographyMono>
          </div>
        </TechPanelSection>
      </TechPanel>

      <TechPanel title="ANDROID LAB · EMULATORS & SCRCPY" cornerAccent borderAccent icon={<ExternalLink size={16} />} className="bg-black/90 border-gray-800 lg:col-span-2">
        <TechPanelSection>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TypographySmall className="text-gray-400">
              Virtual Android devices (AVD create / boot / stop), system images, and a full-frame-rate <code>scrcpy</code> mirror window on the hub host live in the Android Lab.
            </TypographySmall>
            <Link href="/signal/phone?tab=android" className="inline-flex items-center gap-2 px-3 py-2 text-xs font-mono border border-gray-700 bg-gray-900 hover:bg-gray-800 rounded-sm text-gray-100">
              <ExternalLink size={12} /> OPEN ANDROID LAB
            </Link>
          </div>
        </TechPanelSection>
      </TechPanel>
    </div>
  )
}
