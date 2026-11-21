export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { loadBoard, saveBoard } from "@/lib/investigations/erd-store"

/** GET /api/erd — the operator's saved investigation board (empty until something is added). */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "erd:read" })
  if (denied) return denied
  return NextResponse.json({ ok: true, ...loadBoard() })
}

/** PUT /api/erd — persist the board to local-data/erd/board.json (validated, size-capped). */
export async function PUT(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "erd:write" })
  if (denied) return denied
  const len = Number(req.headers.get("content-length") || 0)
  if (len > 25 * 1024 * 1024) return NextResponse.json({ ok: false, error: "board too large" }, { status: 413 })
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 })
  }
  const board = saveBoard(body)
  return NextResponse.json({ ok: true, nodes: board.nodes.length, connections: board.connections.length, updatedAt: board.updatedAt })
}
