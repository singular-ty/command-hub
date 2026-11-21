/**
 * Person & Place Recon → Singular/ty intel graph (source "osint"; cross-linked like every other import).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { nodeId } from "@/lib/intel-graph/model"
import { crossLink, mergeInto, type EdgeInput, type NodeInput } from "@/lib/intel-graph/merge"
import { loadIntelGraph, saveIntelGraph } from "@/lib/intel-graph/store"
import type { Correlation, SiteHit } from "./username"
import type { MediaMeta } from "./exif"
import type { PlaceResult } from "./geo"
import type { SocialscanRow } from "./engines"

type Batch = { nodes: NodeInput[]; edges: EdgeInput[] }
const N = (b: Batch, n: NodeInput) => b.nodes.push({ ...n, source: "osint" })
const E = (b: Batch, s: string, t: string, label: string) => b.edges.push({ source: s, target: t, label, origin: "osint" })

export function usernameBatch(username: string, hits: SiteHit[], correlations: Correlation[], socialscan: SocialscanRow[] = [], scopeName = ""): Batch {
  const b: Batch = { nodes: [], edges: [] }
  const root = nodeId("username", username)
  N(b, { type: "username", value: username, source: "osint", props: { recon_scope: scopeName } })
  for (const h of hits.filter((x) => x.exists)) {
    const acct = nodeId("url", h.url)
    N(b, { type: "url", value: h.url, label: `${h.site}: ${username}`, source: "osint", props: { platform: h.site, ...h.fields } })
    E(b, root, acct, `account on ${h.site} (same handle)`)
    for (const l of h.linked) {
      N(b, { type: l.type, value: l.value, source: "osint", props: { declared_on: h.site } })
      E(b, acct, nodeId(l.type, l.value), l.label)
    }
  }
  for (const r of socialscan.filter((x) => x.exists)) {
    const v = r.link || `${r.platform}:${username}`
    const t = r.link ? "url" : "note"
    N(b, { type: t, value: v, label: `${r.platform}: ${username} (socialscan)`, source: "osint", props: { platform: r.platform, engine: "socialscan" } })
    E(b, root, nodeId(t, v), `handle in use on ${r.platform} (socialscan)`)
  }
  for (const c of correlations.filter((x) => x.kind !== "same-handle")) {
    const [kind, ...rest] = c.to.split(":")
    if (kind === "domain") E(b, root, nodeId("domain", rest.join(":")), `${c.kind}: ${c.detail}`)
    else if (kind === "username" || c.kind === "proven") {
      N(b, { type: "username", value: rest.join(":"), source: "osint" })
      E(b, root, nodeId("username", rest.join(":")), `${c.kind}: ${c.detail}`)
    }
  }
  return b
}

export function mediaBatch(m: MediaMeta, name: string, address?: string): Batch {
  const b: Batch = { nodes: [], edges: [] }
  const doc = nodeId("document", `media:${m.sha256}`)
  N(b, { type: "document", value: `media:${m.sha256}`, label: name || `media ${m.sha256.slice(0, 12)}`, source: "osint", props: { sha256: m.sha256, format: m.format, bytes: String(m.bytes), ...(m.captured ? { captured: m.captured } : {}), ...(m.software ? { software: m.software } : {}), ...(m.serials.length ? { serials: m.serials.join(", ") } : {}) } })
  if (m.gps) {
    const v = `${m.gps.lat},${m.gps.lon}`
    N(b, { type: "location", value: v, label: address ? `${address} (${v})` : v, source: "osint", props: { lat: String(m.gps.lat), lon: String(m.gps.lon), ...(m.gps.alt !== undefined ? { alt_m: String(m.gps.alt) } : {}), ...(address ? { address } : {}) } })
    E(b, doc, nodeId("location", v), "EXIF GPS")
  }
  if (m.captured) {
    N(b, { type: "event", value: `captured ${m.captured}`, source: "osint", props: { timestamp: m.captured } })
    E(b, doc, nodeId("event", `captured ${m.captured}`), "captured at")
  }
  if (m.device) {
    N(b, { type: "technology", value: m.device, source: "osint" })
    E(b, doc, nodeId("technology", m.device), "shot on")
  }
  for (const sn of m.serials) {
    N(b, { type: "record", value: `serial ${sn}`, source: "osint" })
    E(b, doc, nodeId("record", `serial ${sn}`), "device/lens serial")
  }
  for (const p of m.people) {
    N(b, { type: "person", value: p, source: "osint", props: { from: "media metadata (Artist/Owner/Creator/Copyright)" } })
    E(b, doc, nodeId("person", p), "named in metadata")
  }
  return b
}

export function placeBatch(p: PlaceResult): Batch {
  const b: Batch = { nodes: [], edges: [] }
  const v = `${p.lat},${p.lon}`
  const loc = nodeId("location", v)
  N(b, { type: "location", value: v, label: p.address ? `${p.address} (${v})` : v, source: "osint", props: { lat: String(p.lat), lon: String(p.lon), radius_m: String(p.radiusM), ...(p.address ? { address: p.address } : {}) } })
  for (const ph of p.photos.slice(0, 150)) {
    N(b, { type: "document", value: ph.url, label: `${ph.source}: ${ph.title}`.slice(0, 200), source: "osint", props: { taken: ph.taken || "", dist_m: ph.distM !== undefined ? String(Math.round(ph.distM)) : "", source_site: ph.source } })
    E(b, loc, nodeId("document", ph.url), `photo near (${ph.source})`)
    if (ph.author) {
      const au = ph.authorUrl || ph.author
      N(b, { type: "url", value: au, label: `${ph.source} user: ${ph.author}`, source: "osint" })
      E(b, nodeId("document", ph.url), nodeId("url", au), "posted by")
    }
  }
  for (const w of p.wifi.slice(0, 200)) {
    const val = `wifi ${w.bssid}${w.ssid ? " " + w.ssid : ""}`
    N(b, { type: "signal", value: val, label: w.ssid ? `Wi-Fi "${w.ssid}"` : `Wi-Fi ${w.bssid}`, source: "osint", props: { bssid: w.bssid, ssid: w.ssid, last_seen: w.lastSeen || "", encryption: w.encryption || "" } })
    E(b, loc, nodeId("signal", val), "Wi-Fi seen nearby (WiGLE)")
  }
  return b
}

export function commitBatch(b: Batch): { addedNodes: number; addedEdges: number } {
  const merged = mergeInto(loadIntelGraph(), b.nodes, b.edges)
  const linked = crossLink(merged.graph)
  saveIntelGraph(linked.graph)
  return { addedNodes: merged.addedNodes + linked.addedNodes, addedEdges: merged.addedEdges + linked.addedEdges }
}
