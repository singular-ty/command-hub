export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import {
  adbErrorResponse,
  assertSerial,
  auditAdb,
  buildLogcatFilter,
  clampInt,
  guardAdb,
} from "@/lib/phonesuite/adb-route-guard"

/**
 * /api/adb/logcat — bounded logcat reads from your own device.
 *   GET    ?deviceId=SERIAL&lines=300&tag=ActivityManager&priority=W  → `logcat -d -v time -t N [spec]`
 *   DELETE { deviceId }                                               → `logcat -c`
 * Reads are capped (10–2000 lines, 4 MB). Never streams indefinitely.
 */
export async function GET(request: NextRequest) {
  const denied = guardAdb(request, "logcat")
  if (denied) return denied
  const q = new URL(request.url).searchParams
  try {
    const deviceId = assertSerial(q.get("deviceId"))
    const lines = clampInt(q.get("lines"), 10, 2000, 300)
    const filter = buildLogcatFilter(q.get("tag"), q.get("priority"))
    const raw = await adbTools.readLogcat(deviceId, lines, filter)
    const out = raw.split("\n").filter((l) => l.trim() !== "")
    return NextResponse.json({ ok: true, deviceId, lines: out, count: out.length, filter, fetchedAt: new Date().toISOString() })
  } catch (error) {
    return adbErrorResponse("logcat", error)
  }
}

export async function DELETE(request: NextRequest) {
  const denied = guardAdb(request, "logcat")
  if (denied) return denied
  let deviceId = ""
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    deviceId = assertSerial(body.deviceId)
    await adbTools.clearLogcat(deviceId)
    auditAdb({ surface: "logcat", action: "clear", target: deviceId, allowed: true })
    return NextResponse.json({ ok: true, deviceId, cleared: true })
  } catch (error) {
    return adbErrorResponse("logcat", error, deviceId || undefined)
  }
}
