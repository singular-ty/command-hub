/**
 * /api/recon/person — Person & Place Recon (lawful FBStalker/GeoStalker successor). Hub token, fail closed,
 * then the lawful-recon gate (stage 1 env flag → lawful-use ack + basis → typed subject in an active scope →
 * attestation, all audited) BEFORE any third-party call.
 *   GET  → status: enabled?, lawful bases + notice, sites, engines, geo sources, scopes
 *   POST JSON  { capability:"username", username, sites?, socialscan?, ...gate, toGraph? }
 *   POST JSON  { capability:"geo", lat, lon | address, radiusM?, ...gate, toGraph? }
 *   POST multipart { capability:"exif", file, reverse?, engine?, ...gate, toGraph? }
 * gate = { scopeId, attestation, acknowledged:true, lawfulBasis, operator? }
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listScopes } from "@/lib/offsec/scope-ladder"
import { LAWFUL_BASES, LAWFUL_NOTICE, gateRecon, preGate, reconEnabled, type GateInput } from "@/lib/person-recon/gate"
import { SITES, correlateUsername } from "@/lib/person-recon/username"
import { exiftoolBin, runExiftool, runSocialscan, socialscanBin, type SocialscanRow } from "@/lib/person-recon/engines"
import { extractMedia } from "@/lib/person-recon/exif"
import { geocode, placeRecon, reverseGeocode } from "@/lib/person-recon/geo"
import { ikyStatus } from "@/lib/offsec/iky/client"
import { commitBatch, mediaBatch, placeBatch, usernameBatch } from "@/lib/person-recon/graph"

const SURFACE = "person-recon"
const MAX_MEDIA = 25 * 1024 * 1024

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const now = Date.now()
  const iky = await ikyStatus()
  return NextResponse.json({
    ok: true,
    enabled: reconEnabled(),
    notice: LAWFUL_NOTICE,
    lawfulBases: LAWFUL_BASES,
    sites: SITES.map((s) => ({ id: s.id, name: s.name })),
    engines: { socialscan: Boolean(socialscanBin()), exiftool: Boolean(exiftoolBin()) },
    // iKy (GPL-3.0, separately run) keeps its own ladder at /intel/osint; surfaced here as an honest running/not-running state.
    iky: iky.running ? { running: true, url: iky.url, modules: iky.modules.length } : { running: false, reason: iky.reason },
    geoSources: {
      nominatim: "ready",
      wikimediaCommons: "ready",
      flickr: process.env.FLICKR_API_KEY?.trim() ? "ready" : "needs-key",
      wigle: process.env.WIGLE_API_NAME?.trim() && process.env.WIGLE_API_TOKEN?.trim() ? "ready" : "needs-key",
    },
    scopes: listScopes().map((s) => ({
      id: s.id,
      name: s.name,
      active: s.active,
      inWindow: now >= new Date(s.startsAt).getTime() && now <= new Date(s.endsAt).getTime(),
      reconTargets: s.authorizedTargets.filter((t) => /^(username|email|geo|media):/.test(t)),
    })),
  })
}

function gateFields(b: Record<string, unknown>): Omit<GateInput, "capability" | "subject"> {
  return {
    scopeId: b.scopeId ? String(b.scopeId) : undefined,
    attestation: b.attestation ? String(b.attestation) : "",
    acknowledged: b.acknowledged === true || b.acknowledged === "true" || b.acknowledged === "1",
    lawfulBasis: b.lawfulBasis ? String(b.lawfulBasis) : undefined,
    operator: b.operator ? String(b.operator).slice(0, 120) : undefined,
  }
}
const toGraph = (b: Record<string, unknown>) => b.toGraph === true || b.toGraph === "true" || b.toGraph === "1"
function denied(g: { status: number; error: string; detail: string; stage: number }) {
  return NextResponse.json({ ok: false, error: g.error, detail: g.detail, stage: g.stage }, { status: g.status })
}

export async function POST(request: NextRequest) {
  const authDenied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (authDenied) return authDenied
  const ctype = request.headers.get("content-type") || ""
  try {
    if (ctype.includes("multipart/form-data")) {
      const fd = await request.formData()
      const b: Record<string, unknown> = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"))
      if (String(b.capability || "exif") !== "exif") return NextResponse.json({ ok: false, error: "multipart_is_for_exif" }, { status: 400 })
      const file = fd.get("file")
      if (!file || typeof file === "string") return NextResponse.json({ ok: false, error: "file_required" }, { status: 400 })
      if (file.size > MAX_MEDIA) return NextResponse.json({ ok: false, error: "file_too_large", detail: "max 25 MB" }, { status: 413 })
      const buf = Buffer.from(await file.arrayBuffer())
      const meta = extractMedia(buf)
      const g = gateRecon({ capability: "exif", subject: `media:${meta.sha256}`, ...gateFields(b) })
      if (!g.ok) return denied(g)
      let exiftool: Record<string, string> | undefined
      if (b.engine === "exiftool" || meta.format === "unknown") {
        const r = await runExiftool(buf, (file.name.split(".").pop() || "bin").toLowerCase())
        if (r.ok) exiftool = r.tags
        else meta.warnings.push(`exiftool: ${r.error}${r.detail ? " — " + r.detail : ""}`)
      }
      const address = meta.gps && (b.reverse === "1" || b.reverse === "true") ? (await reverseGeocode(meta.gps.lat, meta.gps.lon)) || undefined : undefined
      const graph = toGraph(b) ? commitBatch(mediaBatch(meta, file.name, address)) : undefined
      return NextResponse.json({ ok: true, capability: "exif", file: file.name, meta, ...(exiftool ? { exiftool } : {}), ...(address ? { address } : {}), ...(graph ? { graph } : {}), scope: g.scope.name })
    }

    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const cap = String(b.capability || "")
    if (cap === "username") {
      const u = String(b.username || "").trim().replace(/^@/, "")
      if (!u) return NextResponse.json({ ok: false, error: "username_required" }, { status: 400 })
      const g = gateRecon({ capability: "username", subject: `username:${u}`, ...gateFields(b) })
      if (!g.ok) return denied(g)
      const r = await correlateUsername(u, {}, Array.isArray(b.sites) ? b.sites.map(String) : undefined)
      if (!r.ok) return NextResponse.json(r, { status: 400 })
      let socialscan: { ok: boolean; rows?: SocialscanRow[]; error?: string; detail?: string } | undefined
      if (b.socialscan === true) socialscan = await runSocialscan(u)
      const graph = toGraph(b) ? commitBatch(usernameBatch(u, r.hits, r.correlations, socialscan?.ok ? socialscan.rows : [], g.scope.name)) : undefined
      return NextResponse.json({ capability: "username", ...r, ...(socialscan ? { socialscan } : {}), ...(graph ? { graph } : {}), scope: g.scope.name })
    }
    if (cap === "geo") {
      let lat = Number(b.lat)
      let lon = Number(b.lon)
      let geocoded: string | undefined
      if (!(Number.isFinite(lat) && Number.isFinite(lon)) && b.address) {
        // Pre-gate the parts that do not depend on coordinates before sending the address to Nominatim.
        const pre = preGate({ capability: "geo", subject: `geo-address:${String(b.address).slice(0, 160)}`, ...gateFields(b) })
        if (pre) return denied(pre)
        const gc = await geocode(String(b.address))
        if (!gc.ok) return NextResponse.json({ ok: false, error: "geocode_failed", detail: gc.error }, { status: 404 })
        lat = gc.lat
        lon = gc.lon
        geocoded = gc.display
      }
      if (!(Number.isFinite(lat) && Number.isFinite(lon)) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return NextResponse.json({ ok: false, error: "lat_lon_or_address_required" }, { status: 400 })
      const g = gateRecon({ capability: "geo", subject: `geo:${lat}/${lon}`, ...gateFields(b) })
      if (!g.ok) return denied(g)
      const r = await placeRecon(lat, lon, Number(b.radiusM) || 250)
      if (geocoded && !r.address) r.address = geocoded
      const graph = toGraph(b) ? commitBatch(placeBatch(r)) : undefined
      return NextResponse.json({ ok: true, capability: "geo", ...r, ...(graph ? { graph } : {}), scope: g.scope.name })
    }
    return NextResponse.json({ ok: false, error: "unknown_capability", detail: "username | geo (JSON) or exif (multipart)" }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: "person_recon_error", detail: (e as Error).message.slice(0, 300) }, { status: 500 })
  }
}
