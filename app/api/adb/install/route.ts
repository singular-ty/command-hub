export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import fs from "fs"
import path from "path"
import { type NextRequest, NextResponse } from "next/server"
import { adbTools } from "@/lib/graphene/adbTools"
import {
  LabInputError,
  MAX_APK_BYTES,
  adbErrorResponse,
  assertSerial,
  auditAdb,
  guardAdb,
  phoneSuiteWorkspace,
  safeUploadName,
} from "@/lib/phonesuite/adb-route-guard"

/**
 * POST /api/adb/install — install an APK on your own attached device (`adb install -r`).
 * Body: multipart/form-data { deviceId, apk: File } or JSON { deviceId, file } where `file`
 * names an APK already in the Phone Suite workspace (data/phone-suite/apks).
 */
export async function POST(request: NextRequest) {
  const denied = guardAdb(request, "install")
  if (denied) return denied

  let deviceId = ""
  let target = ""
  try {
    const ws = phoneSuiteWorkspace()
    let apkPath: string
    const ctype = request.headers.get("content-type") || ""
    if (ctype.includes("multipart/form-data")) {
      const form = await request.formData()
      deviceId = assertSerial(form.get("deviceId"))
      const file = form.get("apk")
      if (!file || typeof file === "string") throw new LabInputError("apk file required")
      if (file.size <= 0 || file.size > MAX_APK_BYTES) throw new LabInputError("apk size out of range (max 300 MB)")
      const name = safeUploadName(file.name, ".apk")
      const buf = Buffer.from(await file.arrayBuffer())
      // APKs are zip archives: require the PK\x03\x04 header so arbitrary uploads are refused.
      if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
        throw new LabInputError("file is not an APK (zip header missing)")
      }
      apkPath = path.join(ws.apks, name)
      fs.writeFileSync(apkPath, buf, { mode: 0o600 })
      target = name
    } else {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      deviceId = assertSerial(body.deviceId)
      const name = safeUploadName(body.file, ".apk")
      apkPath = path.join(ws.apks, name)
      if (!fs.existsSync(apkPath)) throw new LabInputError("APK not found in Phone Suite workspace")
      target = name
    }

    await adbTools.installAPK(deviceId, apkPath)
    auditAdb({ surface: "install", action: "install", target: `${deviceId}:${target}`, allowed: true })
    return NextResponse.json({ ok: true, deviceId, installed: target })
  } catch (error) {
    if (!(error instanceof LabInputError)) {
      auditAdb({ surface: "install", action: "install", target: `${deviceId}:${target}`, allowed: false, reason: String(error).slice(0, 200) })
    }
    return adbErrorResponse("install", error, deviceId || undefined)
  }
}
