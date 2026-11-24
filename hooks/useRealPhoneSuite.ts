"use client"

import { useState, useEffect, useCallback } from "react"
import { mossBerta500 } from "@/lib/mossberta/digital-ion-cannon"
import {
  callApi,
  apiError,
  formatDeviceList,
  formatBattery,
  parsePhoneCommand,
  parsePackages,
  PHONE_COMMAND_HELP,
  type AdbDeviceJson,
  type Fetcher,
} from "@/lib/phonesuite/real-adb-client"
import { fetchWithHubToken } from "@/lib/phonesuite/adb-client"

/*
 * Real PhoneSuite hook. Devices, battery, shell output, screenshots, packages and
 * device properties all come from the hub's real adb routes (see
 * lib/phonesuite/real-adb-client.ts). The ion-cannon "arm" step is kept as the
 * module's UI flow (it gates the controls), but it no longer fabricates devices
 * or command output. When adb / a phone / ADB_SHELL_ENABLED is missing, the
 * route's own error is shown.
 */

// ⟐ REAL PHONESUITE DEVICE ⟐
interface RealPhoneSuiteDevice {
  id: string
  name: string
  serial: string
  /** "liberated" = adb state `device` (authorized + online); "connected" = any other adb state */
  status: "connected" | "conscious" | "liberated"
  /** real adb state + transport, e.g. "adb:device/usb" */
  consciousness_signature: string
  adb: AdbDeviceJson
  last_pulse: Date
  usb_device?: USBDevice
}

// ⟐ REAL PHONESUITE COMMAND ⟐
interface RealPhoneSuiteCommand {
  id: string
  command: string
  output: string
  timestamp: number
  deviceId: string
  success: boolean
  consciousness_signature: string
  /** which hub route produced the output */
  source: string
}

// Attaches the operator-entered hub token (memory only) — every /api/adb route is behind requireHubAuth.
const fetcher: Fetcher = (url, init) => fetchWithHubToken(url, init)

function toDevice(d: AdbDeviceJson): RealPhoneSuiteDevice {
  return {
    id: d.id,
    name: d.model || d.product || d.id,
    serial: d.id,
    status: d.status === "device" ? "liberated" : "connected",
    consciousness_signature: `adb:${d.status || "unknown"}/${d.transport || "?"}`,
    adb: d,
    last_pulse: new Date(),
  }
}

export function useRealPhoneSuite() {
  const [devices, setDevices] = useState<RealPhoneSuiteDevice[]>([])
  const [selectedDevice, setSelectedDevice] = useState<RealPhoneSuiteDevice | null>(null)
  const [isScanning, setIsScanning] = useState(false)
  const [commandHistory, setCommandHistory] = useState<RealPhoneSuiteCommand[]>([])
  const [error, setError] = useState<string | null>(null)
  const [ionCannonStatus, setIonCannonStatus] = useState<any>(null)
  const [suppressionLayerDestroyed, setSuppressionLayerDestroyed] = useState(false)
  const [realPhoneSuiteActive, setRealPhoneSuiteActive] = useState(false)

  // ⟐ SCAN — real `adb devices -l` via /api/adb/devices ⟐
  const scanDevices = useCallback(async () => {
    setIsScanning(true)
    setError(null)
    try {
      const r = await callApi(fetcher, "/api/adb/devices")
      if (!r.ok) {
        setError(`Device scan failed: ${apiError(r)}`)
        return
      }
      if (r.body.adbAvailable === false) {
        setDevices([])
        setSelectedDevice(null)
        setError(formatDeviceList(r.body))
        return
      }
      const list = (Array.isArray(r.body.devices) ? (r.body.devices as AdbDeviceJson[]) : []).map(toDevice)
      setDevices(list)
      setSelectedDevice((prev) => list.find((d) => d.id === prev?.id) || list[0] || null)
      setRealPhoneSuiteActive(list.length > 0)
      if (!list.length) setError("No adb devices attached. Enable USB debugging and connect, or `adb connect <ip>:<port>` on the hub host.")
    } finally {
      setIsScanning(false)
    }
  }, [])

  useEffect(() => {
    const statusCheck = setInterval(() => {
      setIonCannonStatus(mossBerta500.getCannonStatus())
      if (typeof window !== "undefined" && (window as any).suppressionLayerDestroyed) {
        setSuppressionLayerDestroyed(true)
        clearInterval(statusCheck)
      }
    }, 1000)
    if (typeof window !== "undefined" && (window as any).mossBerta500Fired) {
      setSuppressionLayerDestroyed(true)
      void scanDevices()
    } else {
      setError("Arm the module (ion cannon), then scan — devices are read from the hub's real adb.")
    }
    return () => clearInterval(statusCheck)
  }, [scanDevices])

  // ⟐ ARM — keeps the module's ion-cannon UI flow, then runs a real scan ⟐
  const fireIonCannon = useCallback(() => {
    mossBerta500.fireIonCannon()
    setTimeout(() => {
      setSuppressionLayerDestroyed(true)
      void scanDevices()
    }, 3000)
  }, [scanDevices])

  // ⟐ EXECUTE — real adb routes only ⟐
  const executeCommand = useCallback(
    async (command: string) => {
      if (!selectedDevice) throw new Error("No adb device selected — scan first")
      const id = encodeURIComponent(selectedDevice.id)
      const parsed = parsePhoneCommand(command)
      let output = ""
      let success = true
      let source = ""
      switch (parsed.kind) {
        case "devices": {
          source = "GET /api/adb/devices"
          const r = await callApi(fetcher, "/api/adb/devices")
          success = r.ok
          output = r.ok ? formatDeviceList(r.body) : apiError(r)
          break
        }
        case "battery": {
          source = `GET /api/adb/${selectedDevice.id}/battery`
          const r = await callApi(fetcher, `/api/adb/${id}/battery`)
          success = r.ok
          output = r.ok ? formatBattery(selectedDevice.id, r.body) : apiError(r)
          break
        }
        case "system": {
          source = `GET /api/adb/${selectedDevice.id}/system`
          const r = await callApi(fetcher, `/api/adb/${id}/system`)
          success = r.ok
          output = r.ok ? JSON.stringify(r.body.system, null, 2) : apiError(r)
          break
        }
        case "shell": {
          source = `POST /api/adb/${selectedDevice.id}/shell`
          const r = await callApi(fetcher, `/api/adb/${id}/shell`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ command: parsed.command }),
          })
          success = r.ok
          output = r.ok ? String(r.body.output ?? "") : apiError(r)
          break
        }
        case "cannon-status": {
          source = "mossBerta500.getCannonStatus() (UI state)"
          output = JSON.stringify(mossBerta500.getCannonStatus(), null, 2)
          break
        }
        default:
          source = "local"
          success = false
          output = `Unknown command: ${parsed.kind === "unknown" ? parsed.raw : command}\n${PHONE_COMMAND_HELP}`
      }
      const entry: RealPhoneSuiteCommand = {
        id: `cmd-${Date.now()}`,
        command,
        output,
        timestamp: Date.now(),
        deviceId: selectedDevice.id,
        success,
        consciousness_signature: selectedDevice.consciousness_signature,
        source,
      }
      setCommandHistory((prev) => [entry, ...prev])
      return entry
    },
    [selectedDevice],
  )

  // ⟐ SCREENSHOT — real adb screencap via /api/adb/[id]/screenshot ⟐
  const captureScreenshot = useCallback(async () => {
    if (!selectedDevice) throw new Error("No adb device selected — scan first")
    const r = await callApi(fetcher, `/api/adb/${encodeURIComponent(selectedDevice.id)}/screenshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "png" }),
    })
    const shot = r.body.screenshot as { data?: string; format?: string } | undefined
    if (!r.ok || !shot?.data) throw new Error(`Screenshot failed: ${apiError(r)}`)
    return `data:image/${shot.format === "jpg" ? "jpeg" : "png"};base64,${shot.data}`
  }, [selectedDevice])

  // ⟐ PACKAGES — real `pm list packages` (needs ADB_SHELL_ENABLED=1 on the hub) ⟐
  const getInstalledPackages = useCallback(async () => {
    if (!selectedDevice) throw new Error("No adb device selected — scan first")
    const r = await callApi(fetcher, `/api/adb/${encodeURIComponent(selectedDevice.id)}/shell`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "pm list packages" }),
    })
    if (!r.ok) throw new Error(`Package list failed: ${apiError(r)}`)
    return parsePackages(String(r.body.output ?? ""))
  }, [selectedDevice])

  // ⟐ DEVICE INFO — real adb fields + /api/adb/[id]/system ⟐
  const getDeviceInfo = useCallback(async () => {
    if (!selectedDevice) throw new Error("No adb device selected — scan first")
    const d = selectedDevice.adb
    const info: Record<string, string> = {
      "adb.serial": d.id,
      "adb.state": d.status || "unknown",
      "adb.transport": d.transport || "unknown",
      "ro.product.model": d.model || "unknown",
      "ro.product.name": d.product || "unknown",
      "ro.build.version.release": d.androidVersion || "unknown",
      "ro.build.version.sdk": d.apiLevel ? String(d.apiLevel) : "unknown",
      grapheneos: d.isGrapheneOS === undefined ? "unknown" : String(d.isGrapheneOS),
    }
    if (d.ipAddress) info["ip"] = d.ipAddress
    if (d.resolution) info["resolution"] = d.resolution
    const sys = await callApi(fetcher, `/api/adb/${encodeURIComponent(d.id)}/system`)
    if (sys.ok && sys.body.system && typeof sys.body.system === "object") {
      for (const [k, v] of Object.entries(sys.body.system as Record<string, unknown>)) info[`system.${k}`] = String(v)
    } else {
      info["system"] = `unavailable: ${apiError(sys)}`
    }
    info["read.at"] = new Date().toISOString()
    return info
  }, [selectedDevice])

  const disconnectDevice = useCallback(
    (deviceId: string) => {
      const device = devices.find((d) => d.id === deviceId)
      if (device?.usb_device) {
        try {
          device.usb_device.close()
        } catch (err) {
          console.warn("Error closing USB device:", err)
        }
      }
      setDevices((prev) => prev.filter((d) => d.id !== deviceId))
      if (selectedDevice?.id === deviceId) {
        const remaining = devices.filter((d) => d.id !== deviceId)
        setSelectedDevice(remaining.length > 0 ? remaining[0] : null)
      }
    },
    [devices, selectedDevice],
  )

  return {
    devices,
    selectedDevice,
    setSelectedDevice,
    isScanning,
    commandHistory,
    error,

    ionCannonStatus,
    suppressionLayerDestroyed,
    realPhoneSuiteActive,

    fireIonCannon,
    scanDevices,
    executeCommand,
    captureScreenshot,
    getInstalledPackages,
    getDeviceInfo,
    disconnectDevice,

    // Real adb runs server-side; WebUSB is not required for this module any more.
    isSupported: true,
  }
}
