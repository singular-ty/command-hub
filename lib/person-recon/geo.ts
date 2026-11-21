/**
 * Place recon — the lawful, modern successor to GeoStalker. Sources that still permit location queries:
 *  - OpenStreetMap Nominatim (free; usage policy: ≤1 req/s, identifying UA) — geocode / reverse geocode.
 *  - Wikimedia Commons geosearch (free) — public, freely-licensed photos taken near the point.
 *  - Flickr photos.search with lat/lon/radius (FLICKR_API_KEY) — public geotagged photos + their owners.
 *  - WiGLE network search (WIGLE_API_NAME + WIGLE_API_TOKEN; non-commercial terms) — Wi-Fi networks seen nearby.
 * Gone for good (see docs/person-recon/GRAPH_SEARCH_HISTORY.md): Instagram/Foursquare/Twitter location search.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { getJson, s, type ReconCtx } from "./http"

export type SourceStatus = { source: string; status: "ok" | "needs_key" | "error"; detail?: string; count: number }
export interface PlacePhoto {
  source: "wikimedia-commons" | "flickr"
  id: string
  title: string
  url: string
  author?: string
  authorUrl?: string
  taken?: string
  lat?: number
  lon?: number
  distM?: number
}
export interface WifiNet {
  ssid: string
  bssid: string
  lat: number
  lon: number
  lastSeen?: string
  encryption?: string
}
export interface PlaceResult {
  lat: number
  lon: number
  radiusM: number
  address?: string
  photos: PlacePhoto[]
  wifi: WifiNet[]
  sources: SourceStatus[]
}

let lastNominatim = 0
async function nominatimSlot(ctx: ReconCtx & { noThrottle?: boolean }) {
  if (ctx.noThrottle) return
  const wait = lastNominatim + 1100 - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastNominatim = Date.now()
}
const nominatimBase = () => (process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org").replace(/\/+$/, "")

export async function geocode(q: string, ctx: ReconCtx & { noThrottle?: boolean } = {}): Promise<{ ok: true; lat: number; lon: number; display: string } | { ok: false; error: string }> {
  await nominatimSlot(ctx)
  const r = await getJson(ctx, `${nominatimBase()}/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`)
  const top = Array.isArray(r.json) ? (r.json[0] as Record<string, unknown> | undefined) : undefined
  if (!top) return { ok: false, error: r.status === 200 ? "not_found" : `nominatim HTTP ${r.status}` }
  return { ok: true, lat: Number(top.lat), lon: Number(top.lon), display: s(top.display_name) }
}

export async function reverseGeocode(lat: number, lon: number, ctx: ReconCtx & { noThrottle?: boolean } = {}): Promise<string | null> {
  await nominatimSlot(ctx)
  const r = await getJson(ctx, `${nominatimBase()}/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lon}`)
  const j = (r.json || {}) as Record<string, unknown>
  return r.status === 200 && s(j.display_name) ? s(j.display_name) : null
}

export function parseCommons(body: unknown): PlacePhoto[] {
  const pages = (((body || {}) as Record<string, unknown>).query as Record<string, unknown> | undefined)?.pages as Record<string, Record<string, unknown>> | undefined
  if (!pages) return []
  return Object.values(pages)
    .map((p) => {
      const ii = ((p.imageinfo || []) as Array<Record<string, unknown>>)[0] || {}
      const co = ((p.coordinates || []) as Array<Record<string, unknown>>)[0] || {}
      const user = s(ii.user)
      return {
        source: "wikimedia-commons" as const,
        id: `commons:${s(p.pageid)}`,
        title: s(p.title).replace(/^File:/, ""),
        url: s(ii.descriptionurl) || `https://commons.wikimedia.org/wiki/${encodeURIComponent(s(p.title))}`,
        ...(user ? { author: user, authorUrl: `https://commons.wikimedia.org/wiki/User:${encodeURIComponent(user)}` } : {}),
        ...(s(ii.timestamp) ? { taken: s(ii.timestamp) } : {}),
        ...(co.lat !== undefined ? { lat: Number(co.lat), lon: Number(co.lon) } : {}),
        ...(co.dist !== undefined ? { distM: Number(co.dist) } : {}),
      }
    })
    .sort((a, b) => (a.distM ?? 0) - (b.distM ?? 0))
}

export function parseFlickr(body: unknown): PlacePhoto[] {
  const photos = ((((body || {}) as Record<string, unknown>).photos as Record<string, unknown> | undefined)?.photo || []) as Array<Record<string, unknown>>
  return photos.map((p) => ({
    source: "flickr" as const,
    id: `flickr:${s(p.id)}`,
    title: s(p.title) || `Flickr photo ${s(p.id)}`,
    url: `https://www.flickr.com/photos/${s(p.owner)}/${s(p.id)}`,
    ...(s(p.ownername) ? { author: s(p.ownername) } : {}),
    authorUrl: `https://www.flickr.com/photos/${s(p.owner)}/`,
    ...(s(p.datetaken) ? { taken: s(p.datetaken) } : {}),
    ...(p.latitude !== undefined ? { lat: Number(p.latitude), lon: Number(p.longitude) } : {}),
  }))
}

export function parseWigle(body: unknown): WifiNet[] {
  const res = (((body || {}) as Record<string, unknown>).results || []) as Array<Record<string, unknown>>
  return res
    .map((n) => ({ ssid: s(n.ssid), bssid: s(n.netid).toLowerCase(), lat: Number(n.trilat), lon: Number(n.trilong), ...(s(n.lastupdt) ? { lastSeen: s(n.lastupdt) } : {}), ...(s(n.encryption) ? { encryption: s(n.encryption) } : {}) }))
    .filter((n) => n.bssid)
}

export async function placeRecon(lat: number, lon: number, radiusM: number, ctx: ReconCtx & { noThrottle?: boolean } = {}, opts: { reverse?: boolean } = {}): Promise<PlaceResult> {
  const r = Math.min(Math.max(Math.round(radiusM || 250), 10), 10_000)
  const out: PlaceResult = { lat, lon, radiusM: r, photos: [], wifi: [], sources: [] }
  const tasks: Array<Promise<void>> = []

  if (opts.reverse !== false) {
    tasks.push(
      reverseGeocode(lat, lon, ctx).then((a) => {
        if (a) out.address = a
        out.sources.push({ source: "OpenStreetMap Nominatim", status: a ? "ok" : "error", count: a ? 1 : 0, ...(a ? {} : { detail: "no address" }) })
      }),
    )
  }
  tasks.push(
    getJson(ctx, `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=${r}&ggslimit=50&ggsnamespace=6&prop=imageinfo|coordinates&iiprop=user|timestamp|url&coprop=dist`).then((res) => {
      if (res.status !== 200) return void out.sources.push({ source: "Wikimedia Commons", status: "error", count: 0, detail: res.error || `HTTP ${res.status}` })
      const p = parseCommons(res.json)
      out.photos.push(...p)
      out.sources.push({ source: "Wikimedia Commons", status: "ok", count: p.length })
    }),
  )
  const flickrKey = (process.env.FLICKR_API_KEY || "").trim()
  if (!flickrKey) out.sources.push({ source: "Flickr", status: "needs_key", count: 0, detail: "Set FLICKR_API_KEY" })
  else
    tasks.push(
      getJson(ctx, `https://api.flickr.com/services/rest/?method=flickr.photos.search&api_key=${encodeURIComponent(flickrKey)}&lat=${lat}&lon=${lon}&radius=${Math.max(r / 1000, 0.01).toFixed(2)}&radius_units=km&has_geo=1&extras=owner_name,date_taken,geo&per_page=100&format=json&nojsoncallback=1`).then((res) => {
        const j = (res.json || {}) as Record<string, unknown>
        if (res.status !== 200 || s(j.stat) !== "ok") return void out.sources.push({ source: "Flickr", status: "error", count: 0, detail: s(j.message) || res.error || `HTTP ${res.status}` })
        const p = parseFlickr(j)
        out.photos.push(...p)
        out.sources.push({ source: "Flickr", status: "ok", count: p.length })
      }),
    )
  const wn = (process.env.WIGLE_API_NAME || "").trim()
  const wt = (process.env.WIGLE_API_TOKEN || "").trim()
  if (!wn || !wt) out.sources.push({ source: "WiGLE", status: "needs_key", count: 0, detail: "Set WIGLE_API_NAME + WIGLE_API_TOKEN" })
  else {
    const dLat = r / 111_320
    const dLon = r / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01))
    tasks.push(
      getJson(ctx, `https://api.wigle.net/api/v2/network/search?onlymine=false&latrange1=${lat - dLat}&latrange2=${lat + dLat}&longrange1=${lon - dLon}&longrange2=${lon + dLon}&resultsPerPage=100`, { headers: { authorization: `Basic ${Buffer.from(`${wn}:${wt}`).toString("base64")}` } }).then((res) => {
        const j = (res.json || {}) as Record<string, unknown>
        if (res.status !== 200 || j.success === false) return void out.sources.push({ source: "WiGLE", status: "error", count: 0, detail: res.status === 401 ? "key rejected (401)" : s(j.message) || res.error || `HTTP ${res.status}` })
        const w = parseWigle(j)
        out.wifi.push(...w)
        out.sources.push({ source: "WiGLE", status: "ok", count: w.length })
      }),
    )
  }
  await Promise.all(tasks)
  return out
}
