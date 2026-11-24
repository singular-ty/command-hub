/**
 * AXIOS memory (kernel §23–§25, §37): append-only, hash-chained. Never invents recall.
 * GET ?q=… → recall (EXACT HIT / NEAR MATCH / … or NO VERIFIED MEMORY FOUND) + chain verification
 * Upload goes through POST /api/truth-lens/axios { command:"MEMORY_UPLOAD", target:"{json}" }.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { bridge, memoryFile } from "@/lib/truth-lens/runner"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  const q = (req.nextUrl.searchParams.get("q") || "").slice(0, 300)
  const r = await bridge("recall", { query: q, memory: memoryFile() })
  return NextResponse.json({ ...r, memory: memoryFile() }, { status: r.ok ? 200 : 502 })
}
