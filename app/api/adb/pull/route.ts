export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import fs from "fs"
import path from "path"
import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import {
  LabInputError,
  MAX_PULL_BYTES,
  adbErrorResponse,
  assertDevicePath,
  assertSerial,
  auditAdb,
  guardAdb,
  phoneSuiteWorkspace,
  safeUploadName,
} from "@/lib/phonesuite/adb-route-guard"

/**
 * POST /api/adb/pull — copy one file from the operator's own device and stream it back as a
 * download. JSON { deviceId, remotePath }. Directories and files over 100 MB are refused.
 */
export async function POST(request: NextRequest) {
  const denied = guardAdb(request, "pull")
  if (denied) return denied

  let deviceId = ""
  let remote = ""
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    deviceId = assertSerial(body.deviceId)
    remote = assertDevicePath(body.remotePath)
    const name = safeUploadName(path.posix.basename(remote))

    const ws = phoneSuiteWorkspace()
    const local = path.join(ws.pull, `${Date.now()}-${name}`)
    let buf: Buffer
    try {
      await adbTools.pullFile(deviceId, remote, local)
      const st = fs.statSync(local)
      if (!st.isFile()) throw new LabInputError("remote path is a directory; pull one file at a time")
      if (st.size > MAX_PULL_BYTES) throw new LabInputError("file too large to stream (max 100 MB)")
      buf = fs.readFileSync(local)
    } finally {
      fs.rmSync(local, { force: true, recursive: true })
    }
    auditAdb({ surface: "pull", action: "pull", target: `${deviceId}:${remote}`, allowed: true })
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    if (!(error instanceof LabInputError)) {
      auditAdb({ surface: "pull", action: "pull", target: `${deviceId}:${remote}`, allowed: false, reason: String(error).slice(0, 200) })
    }
    return adbErrorResponse("pull", error, deviceId || undefined)
  }
}
