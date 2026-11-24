export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import {
  LabInputError,
  adbErrorResponse,
  assertForwardSpec,
  assertSerial,
  auditAdb,
  guardAdb,
} from "@/lib/phonesuite/adb-route-guard"

/**
 * /api/adb/forward — host-loopback port forwards to your own device (`adb forward`).
 *   GET    ?deviceId=SERIAL                      → list forwards for that serial
 *   POST   { deviceId, local, remote }           → add (tcp:PORT | localabstract:NAME)
 *   DELETE { deviceId, local }                   → remove
 * Local tcp ports below 1024 are refused (no privileged listeners).
 */
function assertLocalSpec(v: unknown): string {
  const spec = assertForwardSpec(v)
  if (spec.startsWith("tcp:")) {
    const port = Number.parseInt(spec.slice(4), 10)
    if (port < 1024 || port > 65535) throw new LabInputError("local tcp port must be 1024-65535")
  }
  return spec
}

export async function GET(request: NextRequest) {
  const denied = guardAdb(request, "forward")
  if (denied) return denied
  try {
    const deviceId = assertSerial(new URL(request.url).searchParams.get("deviceId"))
    const forwards = await adbTools.listForwards(deviceId)
    return NextResponse.json({ ok: true, deviceId, forwards })
  } catch (error) {
    return adbErrorResponse("forward", error)
  }
}

export async function POST(request: NextRequest) {
  const denied = guardAdb(request, "forward")
  if (denied) return denied
  let deviceId = ""
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    deviceId = assertSerial(body.deviceId)
    const local = assertLocalSpec(body.local)
    const remote = assertForwardSpec(body.remote)
    const output = await adbTools.forwardPort(deviceId, local, remote)
    auditAdb({ surface: "forward", action: "add", target: `${deviceId}:${local}->${remote}`, allowed: true })
    const forwards = await adbTools.listForwards(deviceId)
    return NextResponse.json({ ok: true, deviceId, output: output.slice(0, 2000), forwards })
  } catch (error) {
    return adbErrorResponse("forward", error, deviceId || undefined)
  }
}

export async function DELETE(request: NextRequest) {
  const denied = guardAdb(request, "forward")
  if (denied) return denied
  let deviceId = ""
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    deviceId = assertSerial(body.deviceId)
    const local = assertForwardSpec(body.local)
    await adbTools.removeForward(deviceId, local)
    auditAdb({ surface: "forward", action: "remove", target: `${deviceId}:${local}`, allowed: true })
    const forwards = await adbTools.listForwards(deviceId)
    return NextResponse.json({ ok: true, deviceId, forwards })
  } catch (error) {
    return adbErrorResponse("forward", error, deviceId || undefined)
  }
}
