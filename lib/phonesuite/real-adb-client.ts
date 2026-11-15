/**
 * Real-ADB client helpers for the Real PhoneSuite hook (hooks/useRealPhoneSuite.ts).
 * Every value comes from the hub's adb routes, which run the real `adb` binary:
 *   GET  /api/adb/devices                 (adb devices -l + getprop)
 *   GET  /api/adb/[deviceId]/battery      (adb shell dumpsys battery, parsed)
 *   GET  /api/adb/[deviceId]/system       (adb shell /proc reads)
 *   POST /api/adb/[deviceId]/shell        (allowlisted adb shell; needs ADB_SHELL_ENABLED=1)
 *   POST /api/adb/[deviceId]/screenshot   (adb screencap + pull)
 * When adb is missing, no device is attached, or a route refuses, the caller gets
 * the route's own error text — never fabricated output.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface AdbDeviceJson {
  id: string
  model?: string
  status?: string
  transport?: string
  product?: string
  androidVersion?: string
  apiLevel?: number
  batteryLevel?: number
  isGrapheneOS?: boolean
  ipAddress?: string
  resolution?: string
}

export interface ApiResult {
  ok: boolean
  status: number
  body: Record<string, unknown>
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<{ status: number; json: () => Promise<unknown> }>

export async function callApi(fetcher: Fetcher, url: string, init?: RequestInit): Promise<ApiResult> {
  try {
    const r = await fetcher(url, { cache: "no-store", ...init })
    const body = ((await r.json().catch(() => ({}))) || {}) as Record<string, unknown>
    return { ok: r.status < 400 && !body.error, status: r.status, body }
  } catch (e) {
    return { ok: false, status: 0, body: { error: e instanceof Error ? e.message : "network error" } }
  }
}

export function apiError(r: ApiResult): string {
  const b = r.body
  const parts = [b.error, b.detail, b.details, b.hint].filter((x) => typeof x === "string" && x) as string[]
  return parts.length ? parts.join(" — ") : `HTTP ${r.status}`
}

/** Format GET /api/adb/devices like `adb devices -l`. */
export function formatDeviceList(body: Record<string, unknown>): string {
  if (body.adbAvailable === false) {
    return `adb unavailable on the hub host.\n${String(body.hint || "")}\n${String(body.details || "")}`.trim()
  }
  const devices = Array.isArray(body.devices) ? (body.devices as AdbDeviceJson[]) : []
  if (!devices.length) return "List of devices attached\n(none — connect a phone with USB debugging enabled, or `adb connect <ip>:<port>`)"
  return [
    "List of devices attached",
    ...devices.map(
      (d) =>
        `${d.id}\t${d.status || "?"}\tmodel:${d.model || "?"} product:${d.product || "?"} transport:${d.transport || "?"}` +
        (d.androidVersion ? ` android:${d.androidVersion}` : "") +
        (d.isGrapheneOS ? " grapheneos" : ""),
    ),
  ].join("\n")
}

/** Format GET /api/adb/[id]/battery (adbTools.getBatteryInfo, parsed from dumpsys battery). */
export function formatBattery(deviceId: string, body: Record<string, unknown>): string {
  const b = (body.battery || {}) as Record<string, unknown>
  return [
    `Battery (adb -s ${deviceId} shell dumpsys battery, parsed by hub):`,
    `  level: ${b.level ?? "unknown"}`,
    `  status: ${b.status ?? "unknown"}`,
    `  temperature: ${b.temperature ?? "unknown"} °C`,
    "  (run `shell dumpsys battery` for the raw dump; needs ADB_SHELL_ENABLED=1)",
  ].join("\n")
}

export type PhoneCommand =
  | { kind: "devices" }
  | { kind: "battery" }
  | { kind: "system" }
  | { kind: "shell"; command: string }
  | { kind: "cannon-status" }
  | { kind: "unknown"; raw: string }

/** Parse terminal input into a real adb action. */
export function parsePhoneCommand(input: string): PhoneCommand {
  const raw = input.trim()
  const lower = raw.toLowerCase()
  if (lower === "adb devices" || lower === "devices") return { kind: "devices" }
  if (lower === "battery" || lower === "adb battery") return { kind: "battery" }
  if (lower === "system" || lower === "liberation status" || lower === "suppression check") return { kind: "system" }
  if (lower === "ion cannon status") return { kind: "cannon-status" }
  const sh = raw.match(/^(?:adb\s+)?shell\s+(.+)$/i)
  if (sh) return { kind: "shell", command: sh[1].trim() }
  return { kind: "unknown", raw }
}

export const PHONE_COMMAND_HELP =
  "Commands: `adb devices`, `battery`, `system`, `shell <cmd>` (allowlisted; hub needs ADB_SHELL_ENABLED=1), `ion cannon status`."

/** Parse `pm list packages` output. */
export function parsePackages(output: string): string[] {
  return output
    .split("\n")
    .map((l) => l.trim().replace(/^package:/, ""))
    .filter(Boolean)
    .sort()
}
