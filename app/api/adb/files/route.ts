export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import { parseLsLa } from "@/lib/phonesuite/device-files"
import { adbErrorResponse, assertDevicePath, assertSerial, guardAdb } from "@/lib/phonesuite/adb-route-guard"

/**
 * GET /api/adb/files?deviceId=SERIAL&path=/sdcard — real `ls -la` of one directory on the
 * operator's own device, parsed into entries. No device → honest 404 device_unavailable.
 */
export async function GET(request: NextRequest) {
  const denied = guardAdb(request, "files")
  if (denied) return denied
  const url = new URL(request.url)
  try {
    const deviceId = assertSerial(url.searchParams.get("deviceId"))
    const dir = assertDevicePath(url.searchParams.get("path") || "/sdcard")
    const raw = await adbTools.listDirectory(deviceId, dir)
    return NextResponse.json({ ok: true, deviceId, path: dir, entries: parseLsLa(raw) })
  } catch (error) {
    return adbErrorResponse("files", error)
  }
}
