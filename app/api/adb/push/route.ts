export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import fs from "fs"
import path from "path"
import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import {
  LabInputError,
  MAX_PUSH_BYTES,
  adbErrorResponse,
  assertDevicePath,
  assertSerial,
  auditAdb,
  guardAdb,
  phoneSuiteWorkspace,
  safeUploadName,
} from "@/lib/phonesuite/adb-route-guard"

/**
 * POST /api/adb/push — copy a file from the operator's browser to their own device.
 * multipart/form-data { deviceId, remoteDir, file }. The file is staged in the gitignored
 * Phone Suite workspace, then `adb push <staged> <remoteDir>/<name>` runs via spawn.
 */
export async function POST(request: NextRequest) {
  const denied = guardAdb(request, "push")
  if (denied) return denied

  let deviceId = ""
  let remote = ""
  try {
    const ctype = request.headers.get("content-type") || ""
    if (!ctype.includes("multipart/form-data")) throw new LabInputError("multipart/form-data upload required")
    const form = await request.formData()
    deviceId = assertSerial(form.get("deviceId"))
    const remoteDir = assertDevicePath(form.get("remoteDir") || "/sdcard/Download")
    const file = form.get("file")
    if (!file || typeof file === "string") throw new LabInputError("file required")
    if (file.size <= 0 || file.size > MAX_PUSH_BYTES) throw new LabInputError("file size out of range (max 200 MB)")
    const name = safeUploadName(file.name)
    remote = assertDevicePath(`${remoteDir.replace(/\/+$/, "")}/${name}`)

    const ws = phoneSuiteWorkspace()
    const staged = path.join(ws.push, `${Date.now()}-${name}`)
    fs.writeFileSync(staged, Buffer.from(await file.arrayBuffer()), { mode: 0o600 })
    try {
      await adbTools.pushFile(deviceId, staged, remote)
    } finally {
      fs.rmSync(staged, { force: true })
    }
    auditAdb({ surface: "push", action: "push", target: `${deviceId}:${remote}`, allowed: true })
    return NextResponse.json({ ok: true, deviceId, remotePath: remote, bytes: file.size })
  } catch (error) {
    if (!(error instanceof LabInputError)) {
      auditAdb({ surface: "push", action: "push", target: `${deviceId}:${remote}`, allowed: false, reason: String(error).slice(0, 200) })
    }
    return adbErrorResponse("push", error, deviceId || undefined)
  }
}
