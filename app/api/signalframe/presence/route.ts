export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { heartbeat, listOnline, leave, postNote, listNotes, presenceStatus } from "@/lib/signalframe/presence"
import {
  busStatus,
  guardSignalFrame,
  isPlainObject,
  MAX_BODY_BYTES,
  readJsonBody,
  rejectUnknownKeys,
  sanitizeDisplayName,
  sfError,
} from "@/lib/signalframe/api-guard"

const SURFACE = "signalframe.presence"

function optString(v: unknown, max: number): string | undefined | false {
  if (v === undefined || v === null) return undefined
  if (typeof v !== "string") return false
  return v.trim().slice(0, max) || undefined
}

export async function GET(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: false, rate: "presence.get" })
  if (!g.ok) return g.response
  const url = new URL(req.url)
  const engagementId = (url.searchParams.get("engagement") || "").slice(0, 100) || undefined
  return NextResponse.json(
    { ...presenceStatus(), bus: busStatus(), online: listOnline(), notes: listNotes(engagementId, 100) },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: true, rate: "presence.post" })
  if (!g.ok) return g.response
  const raw = await readJsonBody(req, MAX_BODY_BYTES.presence, SURFACE)
  if (!raw.ok) return raw.response
  const body = raw.value
  if (!isPlainObject(body)) return sfError(400, "invalid_schema", "Body must be a JSON object.", SURFACE)
  const action = body.action ?? "heartbeat"

  if (action === "heartbeat") {
    const unknown = rejectUnknownKeys(body, ["action", "id", "name", "color", "workspace", "cursor"])
    if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
    const id = optString(body.id, 64)
    const color = optString(body.color, 16)
    const workspace = optString(body.workspace, 100)
    if (id === false || color === false || workspace === false) return sfError(400, "invalid_schema", "id/color/workspace must be strings.", SURFACE)
    if (color && !/^#[0-9a-fA-F]{3,8}$/.test(color)) return sfError(400, "invalid_schema", "color must be a hex colour.", SURFACE)
    let cursor: { x: number; y: number; view?: string } | undefined
    if (body.cursor !== undefined && body.cursor !== null) {
      const c = body.cursor
      if (!isPlainObject(c) || typeof c.x !== "number" || typeof c.y !== "number" || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
        return sfError(400, "invalid_schema", "cursor must be {x:number,y:number}.", SURFACE)
      }
      cursor = { x: Math.round(c.x), y: Math.round(c.y), ...(typeof c.view === "string" ? { view: c.view.slice(0, 64) } : {}) }
    }
    const name = sanitizeDisplayName(body.name, "")
    if (!name) return sfError(400, "invalid_schema", "name is required.", SURFACE)
    const r = heartbeat({ id, name, color, workspace, cursor })
    if (!r.ok) return sfError(400, "invalid_schema", r.error, SURFACE)
    return NextResponse.json({ ...r, bus: busStatus(), hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false })
  }
  if (action === "leave") {
    const unknown = rejectUnknownKeys(body, ["action", "id"])
    if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
    if (typeof body.id !== "string" || !body.id.trim()) return sfError(400, "invalid_schema", "id is required.", SURFACE)
    return NextResponse.json({ ok: leave(body.id.slice(0, 64)), bus: busStatus() })
  }
  if (action === "note") {
    const unknown = rejectUnknownKeys(body, ["action", "engagementId", "body", "displayName", "from"])
    if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
    if (typeof body.engagementId !== "string" || typeof body.body !== "string") {
      return sfError(400, "invalid_schema", "engagementId and body must be strings.", SURFACE)
    }
    if (body.body.length > 4000) return sfError(400, "invalid_schema", "body exceeds 4000 characters.", SURFACE)
    const r = postNote({
      engagementId: body.engagementId,
      // `from` is a legacy display-name alias only; identity is the principal.
      from: sanitizeDisplayName(body.displayName ?? body.from, g.principal.id),
      principal: g.principal.id,
      body: body.body,
    })
    if (!r.ok) return sfError(400, "invalid_schema", r.error, SURFACE)
    return NextResponse.json({ ...r, bus: busStatus(), hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false })
  }
  return sfError(400, "invalid_schema", "action must be heartbeat | leave | note.", SURFACE)
}
