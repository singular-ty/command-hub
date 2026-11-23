/** GET /api/truth-lens/kernel[?doc=kernel|kernel_map|method|method_map|design|opsearch|hub] — kernel + method docs. Read-only. */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { KERNEL_DOCS, type KernelDocId } from "@/lib/truth-lens/catalog"
import { kernelStatus, readKernelDoc } from "@/lib/truth-lens/kernel"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  const doc = req.nextUrl.searchParams.get("doc")
  if (!doc) return NextResponse.json({ ok: true, ...kernelStatus() })
  if (!KERNEL_DOCS.some((d) => d.id === doc)) return NextResponse.json({ ok: false, error: "unknown doc" }, { status: 400 })
  return NextResponse.json({ ok: true, ...readKernelDoc(doc as KernelDocId) })
}
